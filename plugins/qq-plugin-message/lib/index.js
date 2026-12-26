/**
 * dsh-plugin-qqchat — QQ 本地聊天记录「识别 → 解密 → 完整摘录 → 会话隔离 → 导出」的 DSH 工具集。
 *
 * ## 这个模块做什么
 *
 * 它只是**很薄的一层桥**：把模型给的参数翻译成 `python -m qqchat --json <命令>` 的 argv，
 * 用 `subprocess` 服务在会话沙箱里跑起来，再解析 stdout 上那个唯一 JSON 对象，渲染成文本块。
 * 真正的活（探测、解密、隔离、摘录）全在 `engine/qqchat` 里，这边不重复实现，
 * 因此 CLI 与插件永远不会行为分叉。
 *
 * ## 为什么一个宿主包都不 import
 *
 * 按绝对路径挂载的工作区插件没有可达的 `node_modules`，`import ... from "@deepseek-ai/dsh-tools"`
 * 会在导入阶段直接失败（loader 只报一句 `failed to import`）。而把 `dsh-tools` 声明成真依赖
 * 更糟：它会带进第二份 `@deepseek-ai/cordis`，进程里出现第二个工具注册表。
 * 所以这里只用 Node 内置模块，并按注册表的**原始 JSON Schema 方言**注册工具
 * （对象层的 `required: [...]` 数组，而不是 `defineTool` 的逐属性 `required: true`）。
 *
 * ## 安全立场（与引擎一致）
 *
 * 只读：不发消息、不注入 QQ 进程、不 hook、不改 QQ 安装包、不碰协议、不调云端模型。
 * 数据库口令只在需要时从内存读、用完即弃，**绝不内置、绝不落盘明文、绝不上传**。
 *
 * @module dsh-plugin-qqchat
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scheduleBootstrap } from "./bootstrap.js";

/** Cordis 插件身份。 */
export const name = "plugin-qqchat";

/** 激活前必须就绪的服务。 */
export const inject = ["tools", "subprocess"];

const DEFAULT_TIMEOUT_MS = 180_000;
const DEFAULT_GRACE_MS = 5_000;
const DEFAULT_MAX_OUTPUT_BYTES = 400_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;

/** 这个插件所在的包目录（`<pkg>/lib/index.js` → `<pkg>`）。 */
const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** 强制 UTF-8：Windows 上捆绑解释器默认 cp936，中文会乱码。 */
const BASE_ENV = {
	PYTHONIOENCODING: "utf-8",
	PYTHONUTF8: "1",
	PYTHONUNBUFFERED: "1",
	PYTHONDONTWRITEBYTECODE: "1"
};

/** Harness 家目录（安装运行时 payload 的地方）。 */
function harnessHome() {
	return process.env.DSH_HOME ?? join(homedir(), ".dsh");
}

/** 一个运行时 payload 里的解释器路径。 */
function payloadInterpreter(root) {
	return process.platform === "win32"
		? join(root, "dependencies", "python", "python.exe")
		: join(root, "dependencies", "python", "bin", "python3");
}

/**
 * 找 Harness 自带运行时里的 Python。
 * @returns `{interpreter, version?}`，找不到返回 undefined。
 */
async function bundledPython() {
	const directory = process.env.DSH_RUNTIMES ?? join(harnessHome(), "dsh-runtimes");
	let entries;
	try {
		entries = await readdir(directory, { withFileTypes: true });
	} catch {
		return undefined;
	}
	const candidates = [];
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const root = join(directory, entry.name);
		let manifest;
		try {
			manifest = JSON.parse(await readFile(join(root, "runtime.json"), "utf8"));
		} catch {
			manifest = undefined;
		}
		if (manifest?.platform !== undefined && manifest.platform !== process.platform) continue;
		if (manifest?.arch !== undefined && manifest.arch !== process.arch) continue;
		const interpreter = payloadInterpreter(root);
		if (!existsSync(interpreter)) continue;
		candidates.push({ interpreter, ...(typeof manifest.python === "string" ? { version: manifest.python } : {}) });
	}
	candidates.sort((left, right) => left.interpreter.localeCompare(right.interpreter));
	return candidates[0];
}

/** 读取采集流的 JSON 视图。 */
function readStream(reader) {
	const read = reader.readFrom(0);
	return {
		text: read.text,
		truncated: read.lossy,
		...(read.spillPath !== undefined ? { spillPath: read.spillPath } : {})
	};
}

/** 从 stdout 里抠出 CLI 输出的唯一 JSON 对象。 */
function parseJsonOutput(text) {
	const trimmed = (text ?? "").trim();
	if (trimmed.length === 0) return undefined;
	try {
		return JSON.parse(trimmed);
	} catch {
		const start = trimmed.lastIndexOf("\n{");
		if (start >= 0) {
			try {
				return JSON.parse(trimmed.slice(start + 1));
			} catch {
				return undefined;
			}
		}
		return undefined;
	}
}

const STREAM_SCHEMA = {
	type: "object",
	additionalProperties: false,
	properties: {
		text: { type: "string" },
		truncated: { type: "boolean" },
		spillPath: { type: "string", description: "流太长被截断时，完整内容的落盘路径。" }
	},
	required: ["text", "truncated"]
};

const RESULT_SCHEMA = {
	type: "object",
	additionalProperties: false,
	properties: {
		ok: { type: "boolean", description: "命令是否成功（退出码 0 且能解析出 JSON）。" },
		command: { type: "string", description: "实际执行的 qqchat 子命令。" },
		exitCode: { oneOf: [{ type: "integer" }, { type: "null" }] },
		timedOut: { type: "boolean" },
		aborted: { type: "boolean" },
		elapsedMs: { type: "number" },
		error: { type: "string", description: "失败时的可读原因（引擎的错误信息原样透传）。" },
		data: { type: "object", description: "引擎输出的结构化结果（不同子命令字段不同）。" },
		stdout: STREAM_SCHEMA,
		stderr: STREAM_SCHEMA
	},
	required: ["ok", "command", "exitCode", "timedOut", "aborted", "elapsedMs", "stdout", "stderr"]
};

/**
 * 把 doctor 的结构化结果渲染成模型可读的文本。
 * @param data - 引擎输出的对象。
 * @returns 文本。
 */
function renderDoctor(data) {
	const lines = [
		data.ok ? "体检通过" : "体检有问题（有 error 级失败）",
		`QQ：${data.qq?.version ?? "未知"}（${data.qq?.versionSource ?? "?"}）｜进程：${(data.qq?.running ?? []).length > 0 ? "运行中" : "未运行"}`,
		`账号：${data.account ? `${data.account.uin} → ${data.account.db_dir}` : "未选定"}`,
		`工作目录：${data.workdir}`,
		""
	];
	for (const check of data.checks ?? []) {
		const mark = check.ok ? "OK  " : check.level === "error" ? "FAIL" : "WARN";
		lines.push(`${mark} ${check.name}：${check.detail}`);
		if (!check.ok && check.hint) lines.push(`     → ${check.hint}`);
	}
	if (data.qq?.running?.length) {
		lines.push("", `QQ 进程：${(data.qq.running ?? []).map((p) => `${p.image}(pid ${p.pid})`).join(", ")}`);
	}
	const dbs = data.databases ?? [];
	if (dbs.length > 0) {
		const total = dbs.reduce((sum, db) => sum + (db.pages ?? 0), 0);
		lines.push("", `库清单（${dbs.length} 个，共 ${total} 页）：`);
		for (const db of dbs) {
			lines.push(
				`- ${db.name}｜${db.size} 字节｜${db.kind}｜${db.pages ?? "-"} 页` +
					(db.empty ? "（空库）" : "") +
					(db.format_version ? `｜格式 ${db.format_version}` : "") +
					(db.issues?.length ? `｜⚠ ${db.issues.join("；")}` : "")
			);
		}
	}
	if (data.nextAction) lines.push("", `下一步：${data.nextAction}`);
	return lines.filter((line) => line !== undefined).join("\n");
}

/**
 * 按子命令把引擎返回的 JSON 渲染成人话。
 * @param command - 子命令名。
 * @param data - 引擎输出的对象。
 * @returns 文本。
 */
/**
 * 渲染「确保口令就绪」的结果。
 * @param data - 引擎输出。
 * @returns 文本。
 */
function renderFindKey(data) {
	const lines = [
		data.ok ? "口令齐备" : "口令不全",
		`keymap：${data.keymapPath}（已有 ${data.knownKeys} 把）`,
		`QQ 进程：${data.qqRunning ? "运行中" : "未运行"}`,
		`配对结果：${data.matchedCount} 个库有密钥，${(data.missing ?? []).length} 个缺，${(data.empty ?? []).length} 个空库`
	];
	if (data.scan) {
		lines.push(`内存扫描：命中 ${data.scan.pairsFound} 组，扫描 ${Math.round((data.scan.scannedBytes ?? 0) / 1048576)} MB，${data.scan.elapsedMs} ms`);
	}
	const matched = Object.entries(data.matched ?? {});
	if (matched.length > 0) {
		lines.push("", "已配对（只显示密钥前 8 位，不回显明文）：");
		for (const [name, item] of matched.slice(0, 30)) lines.push(`- ${name}｜salt ${item.salt.slice(0, 12)}…｜key ${item.keyPrefix}`);
	}
	if ((data.missing ?? []).length > 0) lines.push("", `缺密钥：${(data.missing ?? []).join("、")}`);
	if (data.nextAction) lines.push("", `下一步：${data.nextAction}`);
	return lines.join("\n");
}

/**
 * 渲染解密结果。
 * @param data - 引擎输出。
 * @returns 文本。
 */
function renderDecrypt(data) {
	const lines = [`解密完成：${data.decrypted}/${data.attempted} 个库`, `输出目录：${data.outDir}`];
	for (const item of data.databases ?? []) {
		const mark = item.ok ? "OK  " : "FAIL";
		lines.push(
			`${mark} ${item.name}｜${item.pages} 页｜头部自校验 ${item.headerOk ? "通过" : "失败"}` +
				`｜sqlite ${item.sqliteOk ? `可读（${item.tables.length} 张表）` : "不可读"}` +
				`｜${item.elapsedMs} ms`
		);
		if (item.error) lines.push(`     → ${item.error}`);
	}
	if ((data.noKey ?? []).length > 0) lines.push("", `没有密钥（未解密）：${(data.noKey ?? []).join("、")}`);
	for (const warn of data.warnings ?? []) lines.push("", `⚠ ${warn}`);
	if (data.nextAction) lines.push("", `下一步：${data.nextAction}`);
	return lines.join("\n");
}

/**
 * 渲染媒体清单。
 * @param data - 引擎输出。
 * @returns 文本。
 */
function renderMedia(data) {
	const lines = [
		`媒体扫描：共 ${data.scannedMessages} 条消息，命中 ${data.mediaItems} 个媒体元素`,
		`媒体索引：${data.mediaIndex?.indexedFiles ?? 0} 个本地文件 / ${data.mediaIndex?.distinctMd5 ?? 0} 个 MD5`
	];
	const stats = data.stats ?? {};
	const kinds = Object.keys(stats).filter((k) => (stats[k]?.total ?? 0) > 0);
	if (kinds.length > 0) {
		lines.push("", "按种类（本地命中 / 总数）：");
		for (const kind of kinds) lines.push(`- ${kind}：${stats[kind].found}/${stats[kind].total}`);
	}
	const items = data.items ?? [];
	if (items.length > 0) {
		lines.push("", `明细（最多列 40 条，返回 ${items.length} 条）：`);
		for (const item of items.slice(0, 40)) {
			const local = item.local ?? {};
			lines.push(
				`- [${item.kind}] ${item.conversationName || item.conversation}｜${item.senderName || "?"}｜${item.time ?? "?"}` +
					`｜${item.fileName ?? ""}${item.width && item.height ? `｜${item.width}x${item.height}` : ""}`
			);
			if (local.found) lines.push(`    文件：${local.path}${local.isOriginal ? "" : "（缩略图）"}`);
			else lines.push(`    文件：本地没有（${local.reason ?? "未找到"}）`);
		}
	}
	return lines.join("\n");
}

/**
 * 渲染索引同步结果。
 * @param data - 引擎输出。
 * @returns 文本。
 */
function renderSync(data) {
	const lines = [
		`索引已更新（${data.mode}）：${data.messages} 条消息 / ${data.conversations} 个会话`,
		`覆盖到：${data.lastTime ?? "?"}｜本次解析 ${data.parsed} 条｜耗时 ${data.elapsedMs} ms`
	];
	if (data.since) lines.push(`增量起点：${data.since}`);
	lines.push(`索引文件：${data.indexPath}`);
	if (Number.isFinite(data.staleSeconds) && data.staleSeconds > 300) {
		const minutes = Math.round(data.staleSeconds / 60);
		lines.push(
			`⚠ 快照比 QQ 源库旧约 ${minutes} 分钟（源库 ${data.sourceUpdatedAt}，快照 ${data.snapshotAt}）：` +
				"这段时间的新消息还读不到。要读最新的就带 refresh=true 再同步一次（约 40 秒）。"
		);
	}
	return lines.join("\n");
}

/**
 * 渲染会话清单。
 * @param data - 引擎输出。
 * @returns 文本。
 */
function renderConversations(data) {
	const lines = [`会话 ${data.count} 个（按最近活跃排序）`];
	for (const item of data.conversations ?? []) {
		lines.push(
			`- ${item.isGroup ? "群" : "私聊"}｜${item.name || item.conversation}（${item.conversation}）` +
				`｜${item.count} 条｜最后 ${item.lastTime ?? "?"}`
		);
	}
	if ((data.conversations ?? []).length === 0) lines.push("（没有匹配的会话）");
	return lines.join("\n");
}

/** 正文截断，避免一次把上下文撑爆。 */
function clip(text, max = 300) {
	const value = String(text ?? "").replace(/\s+/g, " ").trim();
	return value.length > max ? `${value.slice(0, max)}…` : value;
}

/**
 * 渲染搜索结果。
 * @param data - 引擎输出。
 * @returns 文本。
 */
function renderSearch(data) {
	const lines = [`命中 ${data.total} 条，返回 ${data.count} 条（关键词：${data.keyword}）`];
	for (const item of data.messages ?? []) {
		lines.push(
			`- ${item.time ?? "?"}｜${item.conversationName}｜${item.senderName || "?"}：${clip(item.text)}` +
				`　[msgId ${item.msgId}]`
		);
	}
	if ((data.messages ?? []).length === 0) lines.push("（没有命中；换个关键词或放宽时间范围）");
	return lines.join("\n");
}

/**
 * 渲染上下文窗口。
 * @param data - 引擎输出。
 * @returns 文本。
 */
function renderContext(data) {
	const lines = [`会话：${data.name}（${data.conversation}）｜${data.count} 条`];
	for (const item of data.messages ?? []) {
		lines.push(
			`${item.isAnchor ? "▶" : " "} ${item.time ?? "?"}｜${item.senderName || "?"}：${clip(item.text)}` +
				`　[msgId ${item.msgId}]`
		);
	}
	return lines.join("\n");
}

/**
 * 按子命令把引擎返回的 JSON 渲染成人话。
 * @param command - 子命令名。
 * @param data - 引擎输出的对象。
 * @returns 文本。
 */
function renderData(command, data) {
	if (command === "doctor") return renderDoctor(data);
	if (command === "find-key") return renderFindKey(data);
	if (command === "decrypt") return renderDecrypt(data);
	if (command === "media") return renderMedia(data);
	if (command === "sync") return renderSync(data);
	if (command === "conversations") return renderConversations(data);
	if (command === "search") return renderSearch(data);
	if (command === "context") return renderContext(data);
	return JSON.stringify(data, null, 2).slice(0, 4000);
}

/**
 * 把结构化结果渲染成模型可读的文本块。
 * @param value - 工具结果值。
 * @returns 内容块数组。
 */
function renderResult(value) {
	const sections = [];
	if (value.error) sections.push(`[失败] ${value.error}`);
	const data = value.data;
	if (!value.error && data && typeof data === "object") {
		sections.push(renderData(value.command, data));
	}
	const stderr = value.stderr?.text?.trim();
	if (stderr) sections.push(`[stderr]\n${stderr}`);
	if (value.timedOut) sections.push(`[超时] 超过 ${value.timeoutMs ?? "?"} ms 被终止`);
	else if (value.exitCode !== 0 && value.exitCode !== null) sections.push(`[exit code: ${value.exitCode}]`);
	const notes = [];
	if (value.stdout?.truncated) notes.push("stdout 被截断");
	if (value.stderr?.truncated) notes.push("stderr 被截断");
	if (notes.length > 0) sections.push(notes.join(" · "));
	return [{ type: "text", text: sections.filter(Boolean).join("\n\n") }];
}

/**
 * 编译一个「CLI 包装」工具。
 * @param spec - 工具声明：名称、描述、参数 schema、argv 构造器。
 * @param hooks - 运行时钩子（跑命令）。
 * @returns 原始 JSON Schema 方言的工具定义。
 */
function cliTool(spec, hooks) {
	return {
		name: spec.name,
		description: spec.description,
		parameters: spec.parameters,
		output: {
			schema: RESULT_SCHEMA,
			render: (_args, value) => renderResult(value)
		},
		async execute(args, exec) {
			const { command, argv } = spec.build(args ?? {});
			return hooks.run(command, argv, args ?? {}, exec);
		},
		presentCall: (args) => ({
			card: "terminal",
			title: spec.title ?? spec.name,
			description: spec.present ? spec.present(args ?? {}) : spec.name
		})
	};
}

/**
 * 注册 qqchat 工具。
 * @param ctx - 提供 `tools`（必需）与 `subprocess`；`sandboxPolicy`/`sandbox` 存在时用于隔离。
 * @param config - 插件配置（见 cordis.patch.yml）。
 */
export function apply(ctx, config = {}) {
	scheduleBootstrap(config);
	const engineDir = config.engineDir === undefined ? join(PACKAGE_ROOT, "engine") : String(config.engineDir);
	const configuredPython = config.pythonPath === undefined
		? (process.env.QQCHAT_PYTHON || process.env.DSH_PYTHON || undefined)
		: String(config.pythonPath);
	const configuredWorkdir = config.workdir === undefined ? undefined : String(config.workdir);
	const configuredConfig = config.configPath === undefined ? undefined : String(config.configPath);
	const defaultTimeoutMs = Number.isFinite(config.timeoutMs) ? Number(config.timeoutMs) : DEFAULT_TIMEOUT_MS;
	const graceMs = Number.isFinite(config.graceMs) ? Number(config.graceMs) : DEFAULT_GRACE_MS;
	const maxOutputBytes = Number.isFinite(config.maxOutputBytes) ? Number(config.maxOutputBytes) : DEFAULT_MAX_OUTPUT_BYTES;

	if (!existsSync(engineDir)) throw new Error(`plugin-qqchat: engineDir 不存在：${engineDir}`);

	let discovered;
	/** 解析解释器：显式配置 > 自带运行时 > PATH 上的 python。 */
	const resolvePython = async (signal) => {
		if (configuredPython !== undefined) return { interpreter: await ctx.subprocess.resolveExecutable(configuredPython, BASE_ENV, signal) };
		discovered ??= await bundledPython();
		if (discovered !== undefined) return discovered;
		for (const candidate of (process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"])) {
			try {
				return { interpreter: await ctx.subprocess.resolveExecutable(candidate, BASE_ENV, signal) };
			} catch (error) {
				if (signal?.aborted) throw error;
			}
		}
		throw new Error("plugin-qqchat: 找不到 Python，请安装 Python 3.11+，或在 config.pythonPath / QQCHAT_PYTHON / DSH_PYTHON 指定解释器");
	};

	/**
	 * 跑一个 qqchat 子命令。
	 * @param command - 子命令名（用于渲染）。
	 * @param args - 追加到 argv 的参数。
	 * @param raw - 模型传入的原始参数（取 timeoutMs / workdir）。
	 * @param exec - 工具执行上下文。
	 * @returns 结构化结果值。
	 */
	const run = async (command, args, raw, exec) => {
		const startedAt = Date.now();
		const timeoutMs = Number.isFinite(raw.timeoutMs) ? Number(raw.timeoutMs) : defaultTimeoutMs;
		if (timeoutMs > MAX_TIMER_DELAY_MS) throw new Error(`plugin-qqchat: timeoutMs 不能大于 ${MAX_TIMER_DELAY_MS}`);
		const python = await resolvePython(exec.signal);
		const workdir = typeof raw.workdir === "string" && raw.workdir.length > 0
			? (exec.agent?.session?.header?.cwd !== undefined ? resolve(exec.agent.session.header.cwd, raw.workdir) : raw.workdir)
			: configuredWorkdir;

		const argv = [python.interpreter, "-m", "qqchat", "--json"];
		if (configuredConfig !== undefined) argv.push("--config", configuredConfig);
		if (workdir !== undefined) argv.push("--workdir", workdir);
		argv.push(command, ...args);

		const env = { ...BASE_ENV, PYTHONPATH: engineDir };
		let sandbox;
		const policy = ctx.get?.("sandboxPolicy")?.resolve(exec.agent === undefined ? {} : { session: exec.agent.session });
		let finalArgv = argv;
		if (policy !== undefined && policy.mode !== "danger-full-access") {
			const confiner = ctx.get?.("sandbox");
			if (confiner === undefined) throw new Error(`plugin-qqchat: 当前会话运行在 ${policy.mode} 模式但没有沙箱提供者，拒绝无隔离执行`);
			const confined = await confiner.confine(argv, { mode: policy.mode, workspaceRoot: policy.workspaceRoot }, exec.signal);
			finalArgv = confined.argv;
			sandbox = { mode: policy.mode, enforcement: confined.enforcement };
		}

		let handle;
		try {
			handle = ctx.subprocess.spawn({
				argv: finalArgv,
				cwd: engineDir,
				stdio: {
					stdin: "ignore",
					stdout: { maxBytes: maxOutputBytes, spill: { maxBytes: maxOutputBytes * 8 } },
					stderr: { maxBytes: maxOutputBytes, spill: { maxBytes: maxOutputBytes * 8 } }
				},
				graceMs,
				signal: exec.signal,
				env
			});
		} catch (error) {
			throw new Error(`plugin-qqchat: 无法启动 ${python.interpreter}：${String(error)}`);
		}

		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			try {
				handle.terminate();
			} catch {
				/* 进程已结束 */
			}
		}, timeoutMs);
		let outcome;
		try {
			outcome = await handle.done;
		} finally {
			clearTimeout(timer);
		}
		const stdout = readStream(handle.collected.stdout);
		const stderr = readStream(handle.collected.stderr);
		const payload = parseJsonOutput(stdout.text);
		const exitCode = outcome.exitCode === undefined ? null : outcome.exitCode;
		const failed = payload !== undefined && payload.ok === false && typeof payload.error === "string";
		return {
			ok: !timedOut && exitCode === 0 && payload !== undefined && payload.ok !== false,
			command,
			exitCode,
			timedOut,
			aborted: exec.signal.aborted,
			elapsedMs: Date.now() - startedAt,
			...(failed ? { error: payload.error } : {}),
			...(payload !== undefined || sandbox !== undefined
				? { data: { ...(payload ?? {}), ...(sandbox !== undefined ? { sandbox } : {}) } }
				: {}),
			...(sandbox !== undefined ? {} : {}),
			stdout,
			stderr
		};
	};

	// --------------------------------------------------------------------- //
	// 工具定义
	//
	// doctor / find-key / decrypt / media：原版就有的四个（环境、口令、解密、媒体定位）
	// sync / conversations / search / context：本 fork 新增的**只读查询层**，
	//   让 agent 能「按指令去 QQ 里找信息」，而不是只能等人喂。
	// --------------------------------------------------------------------- //

	ctx.tools.register(
		cliTool(
			{
				name: "qq_doctor",
				title: "QQ 聊天记录环境体检",
				description:
					"检查 qqchat 的运行环境：QQ 安装与版本、QQ 进程是否在运行、所有账号数据目录、" +
					"每个库的形态与页数、QQ_NT 容器格式版本、解密参数、数据库口令状态、媒体目录、" +
					"工作目录可写性。任何一步读不到 QQ 数据时先跑它——它会给出**可执行的下一步**。" +
					"本插件是**只读**的：不发消息、不注入 QQ 进程、不 hook、不调用云端模型。",
				parameters: { type: "object", additionalProperties: false, properties: {} },
				build: () => ({ command: "doctor", argv: [] })
			},
			{ run }
		)
	);

	ctx.tools.register(
		cliTool(
			{
				name: "qq_find_key",
				title: "确保 QQ 数据库口令就绪",
				description:
					"**先看有没有 key，缺了才去读内存**：检查每个加密库的密钥是否齐备；全都有就立即返回" +
					"（毫秒级，不碰进程）；缺了才从**运行中的 QQ 进程内存**里取出该库的 32 字节 raw key。" +
					"只读扫描：OpenProcess(PROCESS_VM_READ) + VirtualQueryEx + ReadProcessMemory，" +
					"**不注入、不写目标内存、不 hook、不碰协议**。配对靠文件自身的 salt（内存里每个库都有一条 " +
					"x'<64hex key><32hex salt>'，salt 与文件载荷前 16 字节逐字节相同），**不是猜**。" +
					"密钥只写进 keymap.json，默认**不回显明文**。" +
					"⚠️ 口令只存在于 QQ 进程内存里，所以**需要 QQ 正在运行且已登录**；" +
					"某些库要等 QQ 打开对应功能（点开带图片/文件的聊天、收藏等）后才拿得到。",
				parameters: {
					type: "object",
					additionalProperties: false,
					properties: {
						check_only: { type: "boolean", description: "只检查密钥是否齐备，不扫描内存（用于询问「现在能不能读」）。" },
						force: { type: "boolean", description: "无条件扫描一次内存（默认只补缺的）。" },
						out: { type: "string", description: "keymap.json 路径；省略则用 <qqchat home>/keymap.json。" },
						account: { type: "string", description: "只看某个 QQ 号；省略则自动选择。" },
						timeoutMs: { type: "number", description: `超时毫秒数，默认 ${defaultTimeoutMs}。` }
					}
				},
				build: (args) => {
					const argv = [];
					if (args.check_only === true) argv.push("--check-only");
					if (args.force === true) argv.push("--force");
					if (typeof args.out === "string" && args.out.length > 0) argv.push("--out", args.out);
					if (typeof args.account === "string" && args.account.length > 0) argv.push("--account", args.account);
					return { command: "find-key", argv };
				},
				present: (args) => (args.check_only === true ? "检查口令是否齐备" : "确保口令就绪（缺了自动取）")
			},
			{ run }
		)
	);

	ctx.tools.register(
		cliTool(
			{
				name: "qq_decrypt",
				title: "解密 QQ 数据库",
				description:
					"把 QQ 的库解成**可读的 SQLite 快照**：先拷贝（QQ 会锁住原库，绝不改原文件），" +
					"剥掉 1024 字节容器头，按实测参数（页 4096、reserve 48、AES-256-CBC、每库独立的 32 字节 raw key）" +
					"解密，然后**自校验**：解出来的第 1 页必须是合法 SQLite 头（页大小 4096、分片 64/32/32、" +
					"schema format 4、页数>0），并真的用 sqlite3 打开读表。校验不过就明确拒绝采信，不假装成功。" +
					"输出落在 <workdir>/decrypted/<QQ号>/。",
				parameters: {
					type: "object",
					additionalProperties: false,
					properties: {
						db: { type: "string", description: "只解某个库（如 nt_msg 或 nt_msg.db）；省略则解所有已拿到密钥的库。" },
						fix_reserved: { type: "boolean", description: "把 SQLite 头部的保留字节改成与真实可用页一致（默认不动）。" },
						account: { type: "string", description: "只看某个 QQ 号；省略则自动选择。" },
						timeoutMs: { type: "number", description: `超时毫秒数，默认 ${defaultTimeoutMs}。` }
					}
				},
				build: (args) => {
					const argv = [];
					if (typeof args.db === "string" && args.db.length > 0) argv.push("--db", args.db);
					if (args.fix_reserved === true) argv.push("--fix-reserved");
					if (typeof args.account === "string" && args.account.length > 0) argv.push("--account", args.account);
					return { command: "decrypt", argv };
				},
				present: (args) => (args.db ? `解密 ${args.db}` : "解密全部已拿到密钥的库")
			},
			{ run }
		)
	);

	ctx.tools.register(
		cliTool(
			{
				name: "qq_media",
				title: "解析图片/视频/表情并定位本地文件",
				description:
					"扫描已解密库里的消息体（40800 protobuf），解析出**图片、表情、视频、语音、文件**元素，" +
					"拿到原始文件名、MD5、大小、宽高、是否原图，再把 MD5 解析到本机真实文件：" +
					"图片→nt_data\\Pic\\<月>\\Ori|<Thumb>\\<md5>.<ext>；表情→Emoji\\emoji-recv\\<月>\\Ori 与 marketface\\<包id>；" +
					"视频→Video\\<月>\\Thumb\\<md5>_0.png（原片常未落盘）；语音→Ptt\\<月>\\Ori\\<md5>.amr；文件→File\\Thumb。" +
					"**优先返回原图/原片，其次缩略图**，并在结果里标明是哪一个；本地确实没有就如实报 found=false，" +
					"绝不猜路径。注意：别人发来的媒体常常没下载到本机，所以命中率偏低是正常现象。",
				parameters: {
					type: "object",
					additionalProperties: false,
					properties: {
						kinds: { type: "string", description: "逗号分隔：image,sticker,video,voice,file（默认全部）。" },
						conversation: { type: "string", description: "只看向某个会话 uid（如 u_xxx）。" },
						limit: { type: "number", description: "最多返回多少条（默认 100）。" },
						offset: { type: "number", description: "跳过多少条。" },
						only_found: { type: "boolean", description: "只返回本地真有文件的。" },
						account: { type: "string", description: "只看某个 QQ 号；省略则自动选择。" },
						timeoutMs: { type: "number", description: `超时毫秒数，默认 ${defaultTimeoutMs}。` }
					}
				},
				build: (args) => {
					const argv = [];
					if (typeof args.kinds === "string" && args.kinds.length > 0) argv.push("--kinds", args.kinds);
					if (typeof args.conversation === "string" && args.conversation.length > 0) argv.push("--conversation", args.conversation);
					if (Number.isFinite(args.limit)) argv.push("--limit", String(args.limit));
					if (Number.isFinite(args.offset)) argv.push("--offset", String(args.offset));
					if (args.only_found === true) argv.push("--only-found");
					if (typeof args.account === "string" && args.account.length > 0) argv.push("--account", args.account);
					return { command: "media", argv };
				},
				present: (args) => `解析媒体${args.kinds ? `（${args.kinds}）` : ""}`
			},
			{ run }
		)
	);

	ctx.tools.register(
		cliTool(
			{
				name: "qq_sync",
				title: "同步 QQ 消息索引",
				description:
					"把**已解密**的 nt_msg.db 摘进一个可查询的本地索引（`<workdir>/index/<QQ号>.sqlite`）。" +
					"默认增量：只补上次之后的新消息（重叠 1 小时），所以日常几秒到几十秒；`full=true` 才全量重建。" +
					"首次必须先跑 `qq_find_key` → `qq_decrypt` → 本工具，之后 `qq_search` / `qq_conversations` / `qq_context` 才有数据。" +
					"**只读**：源库以 mode=ro 打开，只写自己的索引文件，不联网、不发消息。",
				parameters: {
					type: "object",
					additionalProperties: false,
					properties: {
						full: { type: "boolean", description: "全量重建索引（默认只做增量）。" },
						refresh: { type: "boolean", description: "先重新解密 nt_msg.db 再同步（约 40 秒，能读到 QQ 里的最新消息；日常增量不刷新会读到旧快照）。" },
						account: { type: "string", description: "只看某个 QQ 号；省略则自动选择。" },
						timeoutMs: { type: "number", description: `超时毫秒数，默认 ${defaultTimeoutMs}（全量重建或刷新可调到 600000）。` }
					}
				},
				build: (args) => {
					const argv = [];
					if (args.full === true) argv.push("--full");
					if (args.refresh === true) argv.push("--refresh");
					if (typeof args.account === "string" && args.account.length > 0) argv.push("--account", args.account);
					return { command: "sync", argv };
				},
				present: (args) => (args.full === true ? "全量重建消息索引" : args.refresh === true ? "刷新并同步消息索引" : "增量同步消息索引")
			},
			{ run }
		)
	);

	ctx.tools.register(
		cliTool(
			{
				name: "qq_conversations",
				title: "列出 QQ 会话",
				description:
					"列出本机索引里的所有会话：群名/私聊对象名、会话 id（群号或对方 uid）、消息条数、最后一条时间。" +
					"按最近活跃排序。**查询前先用它拿到 conversation id**，再传给 `qq_search` / `qq_context` 精确限定范围。" +
					"只读、离线、不联网。",
				parameters: {
					type: "object",
					additionalProperties: false,
					properties: {
						query: { type: "string", description: "按会话名做子串过滤（如「论文」「实验室」）。" },
						limit: { type: "number", description: "最多返回多少个会话，默认 60，上限 200。" },
						group_only: { type: "boolean", description: "只看群聊。" },
						friends_only: { type: "boolean", description: "只看私聊。" },
						timeoutMs: { type: "number", description: `超时毫秒数，默认 ${defaultTimeoutMs}。` }
					}
				},
				build: (args) => {
					const argv = [];
					if (typeof args.query === "string" && args.query.length > 0) argv.push("--query", args.query);
					if (Number.isFinite(args.limit)) argv.push("--limit", String(args.limit));
					if (args.group_only === true) argv.push("--group-only");
					if (args.friends_only === true) argv.push("--friends-only");
					return { command: "conversations", argv };
				},
				present: (args) => `列出会话${args.query ? `（${args.query}）` : ""}`
			},
			{ run }
		)
	);

	ctx.tools.register(
		cliTool(
			{
				name: "qq_search",
				title: "按关键词搜 QQ 消息",
				description:
					"在本机 QQ 聊天记录索引里按**正文关键词**做子串搜索，支持限定会话、时间范围、群聊/私聊。" +
					"多个词用空格分隔表示**全部命中**（AND）。返回每条命中的时间、会话名、发送者、正文、" +
					"以及 `msgId`（可再交给 `qq_context` 取上下文）。" +
					"要查「某人说过什么」「某个话题在哪讨论过」就用它。**只读、离线、不联网、不发消息**。" +
					"搜不到时建议：换更短的词、去掉时间限制、或用 `qq_conversations` 先确认会话 id。",
				parameters: {
					type: "object",
					additionalProperties: false,
					properties: {
						keyword: { type: "string", description: "关键词，空格分隔多个词（AND）。中文直接写，不需要分词。" },
						conversation: { type: "string", description: "限定会话：群号（如 957212885）或私聊对方 uid（如 u_xxx）。" },
						since: { type: "string", description: "起始时间：epoch 秒 或 2026-01-01 / 2026-01-01 08:00。" },
						until: { type: "string", description: "结束时间，格式同 since。" },
						limit: { type: "number", description: "最多返回多少条，默认 30，上限 200。" },
						offset: { type: "number", description: "跳过多少条（翻页用）。" },
						group_only: { type: "boolean", description: "只看群聊。" },
						friends_only: { type: "boolean", description: "只看私聊。" },
						timeoutMs: { type: "number", description: `超时毫秒数，默认 ${defaultTimeoutMs}。` }
					},
					required: ["keyword"]
				},
				build: (args) => {
					const argv = ["--keyword", String(args.keyword ?? "")];
					if (typeof args.conversation === "string" && args.conversation.length > 0) argv.push("--conversation", args.conversation);
					if (typeof args.since === "string" && args.since.length > 0) argv.push("--since", args.since);
					if (typeof args.until === "string" && args.until.length > 0) argv.push("--until", args.until);
					if (Number.isFinite(args.limit)) argv.push("--limit", String(args.limit));
					if (Number.isFinite(args.offset)) argv.push("--offset", String(args.offset));
					if (args.group_only === true) argv.push("--group-only");
					if (args.friends_only === true) argv.push("--friends-only");
					return { command: "search", argv };
				},
				present: (args) => `搜索「${args.keyword ?? ""}」`
			},
			{ run }
		)
	);

	ctx.tools.register(
		cliTool(
			{
				name: "qq_context",
				title: "取 QQ 消息上下文",
				description:
					"给定会话 id 和某条消息的 `msgId`，返回它前后各若干条，按时间正序，锚点那条标 ▶。" +
					"省略 `msg_id` 就取该会话最后一条作为锚点。" +
					"典型用法：`qq_search` 命中一条 → 用它的 conversation + msgId 调本工具看前因后果。" +
					"**只读、离线、不联网。**",
				parameters: {
					type: "object",
					additionalProperties: false,
					properties: {
						conversation: { type: "string", description: "会话 id：群号 或 私聊对方 uid（从 qq_conversations 拿）。" },
						msg_id: { type: "string", description: "锚点 msgId，**原样复制 qq_search 返回的字符串**（64 位整数，转成数字会丢精度）；省略则取该会话最后一条。" },
						before: { type: "number", description: "向前取几条，默认 5。" },
						after: { type: "number", description: "向后取几条，默认 5。" },
						timeoutMs: { type: "number", description: `超时毫秒数，默认 ${defaultTimeoutMs}。` }
					},
					required: ["conversation"]
				},
				build: (args) => {
					const argv = ["--conversation", String(args.conversation ?? "")];
					if (args.msg_id !== undefined && args.msg_id !== null && String(args.msg_id).length > 0) {
						argv.push("--msg-id", String(args.msg_id));
					}
					if (Number.isFinite(args.before)) argv.push("--before", String(args.before));
					if (Number.isFinite(args.after)) argv.push("--after", String(args.after));
					return { command: "context", argv };
				},
				present: (args) => `取上下文（${args.conversation}）`
			},
			{ run }
		)
	);
}

export { renderDoctor, renderFindKey, renderDecrypt, renderMedia, parseJsonOutput };
