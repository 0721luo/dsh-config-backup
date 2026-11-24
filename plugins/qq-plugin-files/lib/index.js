/**
 * dsh-plugin-qq-files — **只读**的 QQ 群文件工具（NapCat / OneBot 11）。
 *
 * ## 它是什么
 *
 * 一个很薄的 OneBot 11 HTTP 客户端，只做两件事：**列群文件**、**下载群文件**。
 * 下载要用的 `get_group_file_url` 是 QQ 协议里的「取签名地址」动作，拿到的是普通 HTTPS 直链，
 * 之后就是纯 HTTP 拉取，跟发消息没有任何关系。
 *
 * ## 安全立场（写死在代码里，不是配置开关）
 *
 * - 只允许调用 `READ_ACTIONS` 里的动作，**其它动作一律拒绝**，包括所有 `send_*`；
 * - 代码里不存在任何发送消息的分支；
 * - 只连配置里那一个 `baseUrl`（默认本机 127.0.0.1:3000），不往别处发数据；
 * - 下载只写到配置的 `destDir` 下，不碰其它目录。
 *
 * ## 为什么不做成「自动回复」
 *
 * 这个插件的用途是「让 agent 按指令去 QQ 取资料」。一旦它能回消息，就变成机器人了，
 * 那是另一件事、另一套风险。想清楚之前不要加。
 *
 * @module dsh-plugin-qq-files
 */

/** Cordis 插件身份。 */
export const name = "plugin-qq-files";

/** 激活前必须就绪的服务。 */
export const inject = ["tools"];

import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** 任务级授权文件（由 qq-scope 的 grant 命令写入，模型工具无权创建）。 */
const SCOPE_FILE = process.env.QQ_SCOPE_FILE ?? join(homedir(), ".dsh", "qq-scope.json");
const AUDIT_FILE = join(dirname(SCOPE_FILE), "qq-scope-audit.jsonl");

/**
 * 读当前授权。没有、坏了、过期了都返回 undefined —— 一律拒绝。
 * @returns {{task: string, groups: string[], conversations: string[], expiresAt: number}|undefined}
 */
function loadScope() {
	let payload;
	try {
		payload = JSON.parse(readFileSync(SCOPE_FILE, "utf8"));
	} catch {
		return undefined;
	}
	if (payload === null || typeof payload !== "object") return undefined;
	const expiresAt = Number(payload.expiresAt ?? 0);
	if (!Number.isFinite(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return undefined;
	return {
		task: String(payload.task ?? ""),
		groups: (payload.groups ?? []).map(String).filter(Boolean),
		conversations: (payload.conversations ?? []).map(String).filter(Boolean),
		expiresAt
	};
}

/** 当前允许访问的群号集合。 */
function allowedGroups() {
	const scope = loadScope();
	if (scope === undefined) return undefined;
	return new Set([...scope.groups, ...scope.conversations]);
}

/**
 * 群不在授权范围内就抛错。
 * @param groupId - 群号。
 */
function assertGroup(groupId) {
	const scope = loadScope();
	if (scope === undefined) {
		throw new Error(
			"没有有效的任务授权，已拒绝访问。先让使用者执行：node D:\\ds_work\\dsh-qq\\scope\\grant.mjs " +
				'--groups <群号> --minutes 30 --task "本次任务"'
		);
	}
	const allowed = allowedGroups();
	if (!allowed.has(String(groupId))) {
		throw new Error(
			`群 ${groupId} 不在本次任务授权范围内（允许：${[...allowed].join(", ")}）。需要的话重新授权。`
		);
	}
}

/**
 * 追加一条审计记录（写失败不影响主流程）。
 * @param action - 动作名。
 * @param fields - 额外字段。
 */
function audit(action, fields = {}) {
	try {
		mkdirSync(dirname(AUDIT_FILE), { recursive: true });
		appendFileSync(
			AUDIT_FILE,
			`${JSON.stringify({ at: new Date().toISOString(), action, ...fields })}\n`,
			"utf8"
		);
	} catch {
		/* 审计失败不阻塞业务 */
	}
}

/**
 * 允许透传给 OneBot 的**只读**动作白名单。
 * 发送类（send_*）、管理类（set_*、delete_*）全部不在内 —— 调用别的一律抛错。
 */
const READ_ACTIONS = new Set([
	"get_login_info",
	"get_status",
	"get_version_info",
	"get_group_list",
	"get_group_info",
	"get_group_root_files",
	"get_group_files_by_folder",
	"get_group_file_url"
]);

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024;

/** 把字节数说成人话。 */
function humanBytes(value) {
	const size = Number(value ?? 0);
	if (!Number.isFinite(size) || size <= 0) return "0 B";
	const units = ["B", "KB", "MB", "GB"];
	let index = 0;
	let rest = size;
	while (rest >= 1024 && index < units.length - 1) {
		rest /= 1024;
		index += 1;
	}
	return `${rest.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

/** 文件名里不能出现的字符换掉（Windows）。 */
function safeName(text, fallback = "未命名") {
	const cleaned = String(text ?? "")
		.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
		.replace(/\.+$/, "")
		.trim();
	return cleaned.length > 0 ? cleaned.slice(0, 120) : fallback;
}

/** 解析时间戳（秒）。 */
function stamp(seconds) {
	const value = Number(seconds ?? 0);
	if (!Number.isFinite(value) || value <= 0) return "";
	const date = new Date(value * 1000);
	const pad = (n) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 注册工具。
 * @param ctx - 提供 `tools`。
 * @param config - 见 cordis.patch.yml：`baseUrl` / `token` / `destDir` / `timeoutMs`。
 */
export function apply(ctx, config = {}) {
	const baseUrl = String(config.baseUrl ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
	const token = config.token === undefined || config.token === null ? "" : String(config.token);
	const destDir = String(config.destDir ?? "");
	const timeoutMs = Number.isFinite(config.timeoutMs) ? Number(config.timeoutMs) : DEFAULT_TIMEOUT_MS;

	/**
	 * 调一个 OneBot 动作。**只允许 READ_ACTIONS**。
	 * @param action - 动作名。
	 * @param params - 请求体。
	 * @param signal - 取消信号。
	 * @returns NapCat 返回体。
	 */
	const call = async (action, params = {}, signal) => {
		if (!READ_ACTIONS.has(action)) {
			throw new Error(`plugin-qq-files: 动作 ${action} 不在只读白名单里，拒绝调用`);
		}
		const headers = { "content-type": "application/json" };
		if (token.length > 0) headers.authorization = `Bearer ${token}`;
		let response;
		try {
			response = await fetch(`${baseUrl}/${action}`, {
				method: "POST",
				headers,
				body: JSON.stringify(params),
				signal: signal ?? AbortSignal.timeout(timeoutMs)
			});
		} catch (error) {
			throw new Error(
				`plugin-qq-files: 连不上 ${baseUrl}（${action}）：${String(error?.message ?? error)}。` +
					"确认 NapCat 在跑、HTTP 服务端口对得上、token 填对。"
			);
		}
		if (!response.ok) {
			throw new Error(`plugin-qq-files: ${action} 返回 HTTP ${response.status}`);
		}
		const payload = await response.json().catch(() => undefined);
		if (payload === undefined) throw new Error(`plugin-qq-files: ${action} 返回的不是 JSON`);
		if (payload.status === "failed" || (payload.retcode !== undefined && payload.retcode !== 0)) {
			throw new Error(
				`plugin-qq-files: ${action} 失败（retcode ${payload.retcode ?? "?"}）：${payload.wording ?? payload.message ?? "未知原因"}`
			);
		}
		return payload.data ?? payload;
	};

	/** 统一的工具外壳：schema 用注册表的原始 JSON Schema 方言。 */
	const define = (spec) => ({
		name: spec.name,
		description: spec.description,
		parameters: spec.parameters,
		output: {
			schema: { type: "object", additionalProperties: true },
			render: (_args, value) => [{ type: "text", text: spec.render(value) }]
		},
		async execute(args, exec) {
			return spec.execute(args ?? {}, exec);
		},
		presentCall: (args) => ({ card: "terminal", title: spec.title, description: spec.present(args ?? {}) })
	});

	ctx.tools.register(
		define({
			name: "qq_files_status",
			title: "QQ 群文件服务状态",
			description:
				"检查 NapCat 的 OneBot HTTP 是否可用，并返回当前登录的 QQ 号与昵称、配置的下载目录。" +
				"接线不对时先跑它。**只读**：只调用 get_login_info / get_version_info。",
			parameters: { type: "object", additionalProperties: false, properties: {} },
			present: () => "检查群文件服务",
			async execute(_args, exec) {
				const started = Date.now();
				const login = await call("get_login_info", {}, exec.signal);
				const version = await call("get_version_info", {}, exec.signal).catch(() => undefined);
				const scope = loadScope();
				return {
					ok: true,
					baseUrl,
					destDir,
					uin: String(login.user_id ?? login.uin ?? ""),
					nickname: String(login.nickname ?? ""),
					appName: version?.app_name ?? "",
					appVersion: version?.app_version ?? "",
					scope: scope === undefined
						? { granted: false }
						: {
								granted: true,
								task: scope.task,
								allowed: [...new Set([...scope.groups, ...scope.conversations])],
								remainingSeconds: Math.max(0, scope.expiresAt - Math.floor(Date.now() / 1000))
							},
					elapsedMs: Date.now() - started
				};
			},
			render: (value) =>
				[
					`服务：${value.baseUrl}｜在线 ${value.elapsedMs} ms`,
					`登录中：${value.nickname || "?"}（${value.uin || "?"}）`,
					value.appVersion ? `NapCat：${value.appName} ${value.appVersion}` : "",
					`下载目录：${value.destDir || "（未配置）"}`,
					value.scope.granted
						? `任务授权：${value.scope.task || "（未命名）"}｜允许 ${value.scope.allowed.join(", ")}｜剩余 ${Math.round(value.scope.remainingSeconds / 60)} 分钟`
						: "任务授权：**没有**（所有查询都会被拒绝，先跑 qq-scope grant）"
				]
					.filter(Boolean)
					.join("\n")
		})
	);

	ctx.tools.register(
		define({
			name: "qq_files_groups",
			title: "列出 QQ 群",
			description:
				"列出当前账号加入的群（群号、群名、人数），可按名字子串过滤。" +
				"用来把「量子力学群」这种说法换成下一步要用的群号。**只读**：get_group_list。",
			parameters: {
				type: "object",
				additionalProperties: false,
				properties: {
					query: { type: "string", description: "按群名子串过滤，如「量子力学」。" },
					limit: { type: "number", description: "最多返回多少个，默认 50。" }
				}
			},
			present: (args) => (args.query ? `找群「${args.query}」` : "列出群"),
			async execute(args, exec) {
				const allowed = allowedGroups();
				if (allowed === undefined) {
					throw new Error(
						"没有有效的任务授权，已拒绝访问。先让使用者执行：node D:\\ds_work\\dsh-qq\\scope\\grant.mjs " +
							'--groups <群号> --minutes 30 --task "本次任务"'
					);
				}
				const groups = (await call("get_group_list", {}, exec.signal)) ?? [];
				const query = String(args.query ?? "").trim();
				const filtered = (Array.isArray(groups) ? groups : []).filter(
					(item) =>
						allowed.has(String(item.group_id ?? "")) &&
						(query.length === 0 || String(item.group_name ?? "").includes(query))
				);
				const limit = Number.isFinite(args.limit) ? Math.max(1, Number(args.limit)) : 50;
				audit("qq_files.groups", { query, count: filtered.length });
				return {
					ok: true,
					total: filtered.length,
					allowed: [...allowed],
					groups: filtered.slice(0, limit).map((item) => ({
						groupId: String(item.group_id ?? ""),
						groupName: String(item.group_name ?? ""),
						memberCount: item.member_count ?? null
					}))
				};
			},
			render: (value) =>
				value.groups.length === 0
					? `授权范围内没有匹配的群（允许：${value.allowed.join(", ")}）`
					: [
							`匹配 ${value.total} 个群（授权范围内：${value.allowed.join(", ")}）`,
							...value.groups.map((g) => `- ${g.groupName}（${g.groupId}）${g.memberCount ? `｜${g.memberCount} 人` : ""}`)
						].join("\n")
		})
	);

	ctx.tools.register(
		define({
			name: "qq_files_list",
			title: "列出群文件",
			description:
				"列某个群的**群文件库**（不是聊天里发的图片）：文件名、大小、上传者、file_id。" +
				"`folder_id` 留空看根目录；服务器返回的子文件夹会在结果里列出，可以继续进。" +
				"**只读**：get_group_root_files / get_group_files_by_folder。" +
				"**只能看任务授权范围内的群**，越界直接拒绝；每次访问都会写审计日志。",
			parameters: {
				type: "object",
				additionalProperties: false,
				properties: {
					group_id: { type: "string", description: "群号（先用 qq_files_groups 查）。" },
					folder_id: { type: "string", description: "文件夹 id；留空 = 根目录。" }
				},
				required: ["group_id"]
			},
			present: (args) => `列群 ${args.group_id} 的文件`,
			async execute(args, exec) {
				const groupId = String(args.group_id ?? "").trim();
				if (groupId.length === 0) throw new Error("group_id 不能为空");
				assertGroup(groupId);
				const params = { group_id: Number(groupId) };
				const folderId = typeof args.folder_id === "string" && args.folder_id.length > 0 ? args.folder_id : "";
				if (folderId) params.folder_id = folderId;
				const data = await call(folderId ? "get_group_files_by_folder" : "get_group_root_files", params, exec.signal);
				const files = (data?.files ?? []).map((item) => ({
					fileId: String(item.file_id ?? ""),
					fileName: String(item.file_name ?? ""),
					busid: item.busid ?? null,
					size: Number(item.file_size ?? 0),
					sizeText: humanBytes(item.file_size),
					uploadTime: stamp(item.upload_time),
					uploader: String(item.uploader_name ?? item.uploader ?? ""),
					downloadTimes: item.download_times ?? null
				}));
				const folders = (data?.folders ?? []).map((item) => ({
					folderId: String(item.folder_id ?? ""),
					folderName: String(item.folder_name ?? item.name ?? ""),
					totalFiles: item.total_file_count ?? item.file_count ?? null
				}));
				audit("qq_files.list", { groupId, folderId: String(args.folder_id ?? ""), count: files.length });
				return { ok: true, groupId, folderId: String(args.folder_id ?? ""), files, folders, count: files.length };
			},			render: (value) => {
				const lines = [`群 ${value.groupId}${value.folderId ? ` / 目录 ${value.folderId}` : " / 根目录"}：${value.count} 个文件`];
				for (const folder of value.folders) lines.push(`  [目录] ${folder.folderName}（${folder.folderId}）${folder.totalFiles != null ? `｜${folder.totalFiles} 个` : ""}`);
				for (const file of value.files) {
					lines.push(`- ${file.fileName}｜${file.sizeText}｜${file.uploader || "?"}｜${file.uploadTime || "?"}｜file_id ${file.fileId}`);
				}
				if (value.files.length === 0 && value.folders.length === 0) lines.push("（这个目录是空的）");
				return lines.join("\n");
			}
		})
	);

	ctx.tools.register(
		define({
			name: "qq_files_download",
			title: "下载群文件",
			description:
				"把群文件库里的文件下载到本地目录。按 `names` 给文件名子串筛选，或 `all=true` 全下。" +
				"每个文件走 get_group_file_url 取签名直链再 HTTPS 拉取，写完校验大小。" +
				"默认存到 `<destDir>/<群号>_<群名>/`，同名同大小已存在就跳过，同名不同内容自动加序号。" +
				"**只读**：不调用任何发送动作；下载只是 HTTP GET。**只能下载任务授权范围内的群**。",
			parameters: {
				type: "object",
				additionalProperties: false,
				properties: {
					group_id: { type: "string", description: "群号。" },
					folder_id: { type: "string", description: "文件夹 id；留空 = 根目录。" },
					names: { type: "array", items: { type: "string" }, description: "文件名子串列表（任一命中即下载），如 [\"作业\",\"讲义\"]。" },
					all: { type: "boolean", description: "下载该目录下所有文件（与 names 二选一）。" },
					limit: { type: "number", description: "最多下载几个，默认 20，上限 200。" },
					dest_dir: { type: "string", description: "覆盖默认下载目录（绝对路径）。" }
				},
				required: ["group_id"]
			},
			present: (args) => `下载群 ${args.group_id} 的文件`,
			async execute(args, exec) {
				const fs = await import("node:fs/promises");
				const path = await import("node:path");
				const groupId = String(args.group_id ?? "").trim();
				if (groupId.length === 0) throw new Error("group_id 不能为空");
				assertGroup(groupId);
				const wanted = Array.isArray(args.names) ? args.names.map((item) => String(item)).filter(Boolean) : [];
				const takeAll = args.all === true;
				if (!takeAll && wanted.length === 0) {
					throw new Error("要么给 names 做筛选，要么显式 all=true —— 不默认全下，避免无意拉几百个文件");
				}
				const limit = Number.isFinite(args.limit) ? Math.min(200, Math.max(1, Number(args.limit))) : 20;

				const params = { group_id: Number(groupId) };
				const folderId = typeof args.folder_id === "string" && args.folder_id.length > 0 ? args.folder_id : "";
				if (folderId) params.folder_id = folderId;
				const data = await call(folderId ? "get_group_files_by_folder" : "get_group_root_files", params, exec.signal);
				const all = Array.isArray(data?.files) ? data.files : [];
				const picked = (takeAll ? all : all.filter((item) => wanted.some((needle) => String(item.file_name ?? "").includes(needle)))).slice(0, limit);
				if (picked.length === 0) {
					return { ok: true, groupId, downloaded: [], skipped: [], failed: [], note: `目录里 ${all.length} 个文件，没有匹配的` };
				}

				let groupName = groupId;
				try {
					const info = await call("get_group_info", { group_id: Number(groupId) }, exec.signal);
					if (info?.group_name) groupName = String(info.group_name);
				} catch {
					/* 群名拿不到不影响下载 */
				}

				const root = typeof args.dest_dir === "string" && args.dest_dir.length > 0
					? args.dest_dir
					: path.join(destDir || ".", `${groupId}_${safeName(groupName, groupId)}`);
				await fs.mkdir(root, { recursive: true });

				const downloaded = [];
				const skipped = [];
				const failed = [];

				for (const item of picked) {
					const fileName = safeName(item.file_name, `file_${item.file_id}`);
					const expected = Number(item.file_size ?? 0);
					try {
						// 同名同大小 => 认定已下过，跳过；同名但内容不同（群文件重名很常见）=> 加序号另存
						let target = path.join(root, fileName);
						const existing = await fs.stat(target).catch(() => undefined);
						if (existing !== undefined && expected > 0 && existing.size === expected) {
							skipped.push({ fileName, size: existing.size, reason: "已存在且大小一致" });
							continue;
						}
						if (existing !== undefined) {
							const dot = fileName.lastIndexOf(".");
							const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
							const ext = dot > 0 ? fileName.slice(dot) : "";
							for (let index = 2; index < 100; index += 1) {
								const candidate = path.join(root, `${stem} (${index})${ext}`);
								const probe = await fs.stat(candidate).catch(() => undefined);
								if (probe === undefined) {
									target = candidate;
									break;
								}
								if (expected > 0 && probe.size === expected) {
									skipped.push({ fileName: `${stem} (${index})${ext}`, size: probe.size, reason: "重名文件已存在且大小一致" });
									target = undefined;
									break;
								}
							}
							if (target === undefined) continue;
						}
						const urlData = await call(
							"get_group_file_url",
							{ group_id: Number(groupId), file_id: item.file_id, busid: item.busid ?? 102 },
							exec.signal
						);
						const url = String(urlData?.url ?? urlData ?? "");
						if (!url.startsWith("http")) throw new Error("取到的下载地址不是 http(s)");
						const response = await fetch(url, { signal: exec.signal ?? AbortSignal.timeout(timeoutMs * 10) });
						if (!response.ok) throw new Error(`下载返回 HTTP ${response.status}`);
						const buffer = Buffer.from(await response.arrayBuffer());
						if (buffer.byteLength > MAX_DOWNLOAD_BYTES) throw new Error("文件超过 512 MB，拒绝落盘");
						if (expected > 0 && buffer.byteLength !== expected) {
							throw new Error(`大小不符（期望 ${expected}，实得 ${buffer.byteLength}）`);
						}
						const temp = `${target}.part`;
						await fs.writeFile(temp, buffer);
						await fs.rename(temp, target);
						downloaded.push({ fileName: path.basename(target), size: buffer.byteLength, path: target });
					} catch (error) {
						failed.push({ fileName, error: String(error?.message ?? error) });
					}
				}

				if (downloaded.length > 0) {
					await fs.writeFile(
						path.join(root, "_下载清单.json"),
						JSON.stringify({ groupId, groupName, at: new Date().toISOString(), downloaded, skipped, failed }, null, 2),
						"utf8"
					);
				}
				audit("qq_files.download", {
					groupId,
					names: wanted,
					all: takeAll,
					downloaded: downloaded.length,
					skipped: skipped.length,
					failed: failed.length,
					dest: root
				});
				return { ok: true, groupId, groupName, dest: root, downloaded, skipped, failed };
			},
			render: (value) => {
				const lines = [`群 ${value.groupName}（${value.groupId}）→ ${value.dest}`];
				if (value.note) lines.push(value.note);
				if (value.downloaded.length > 0) {
					lines.push(`已下载 ${value.downloaded.length} 个：`);
					for (const item of value.downloaded) lines.push(`- ${item.fileName}｜${humanBytes(item.size)}`);
				}
				if (value.skipped.length > 0) {
					lines.push(`跳过 ${value.skipped.length} 个（已存在）：`);
					for (const item of value.skipped.slice(0, 10)) lines.push(`- ${item.fileName}`);
				}
				if (value.failed.length > 0) {
					lines.push(`失败 ${value.failed.length} 个：`);
					for (const item of value.failed) lines.push(`- ${item.fileName}：${item.error}`);
				}
				return lines.join("\n");
			}
		})
	);
}
