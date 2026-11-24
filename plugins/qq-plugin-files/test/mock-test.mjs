// 绂荤嚎楠屾敹锛氱敤鍋?OneBot 鏈嶅姟鍣ㄨ窇閫氥€屽垪缇?鈫?鍒楁枃浠?鈫?涓嬭浇銆嶅叏閾捐矾锛屼笉纰扮湡 QQ銆?import * as http from "node:http";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as plugin from "file:///D:/ds_work/dsh-qq/plugin-files/lib/index.js";

const PDF = Buffer.alloc(85098, 7);
const calls = [];

const server = http.createServer(async (req, res) => {
  const action = (req.url ?? "/").slice(1);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  calls.push(action);

  if (action.startsWith("file")) {
    res.writeHead(200, { "content-type": "application/pdf" });
    res.end(PDF);
    return;
  }

  const ok = (data) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "ok", retcode: 0, data }));
  };

  if (action === "get_login_info") return ok({ user_id: 3532448504, nickname: "娴嬭瘯鍙? });
  if (action === "get_version_info") return ok({ app_name: "NapCat", app_version: "4.18.42" });
  if (action === "get_group_list")
    return ok([
      { group_id: 930599350, group_name: "2026骞?閲忓瓙鍔涘", member_count: 88 },
      { group_id: 957212885, group_name: "椋庤摑涔嬭交", member_count: 1200 }
    ]);
  if (action === "get_group_info") return ok({ group_id: 930599350, group_name: "2026骞?閲忓瓙鍔涘" });
  if (action === "get_group_root_files")
    return ok({
      files: [
        { file_id: "f1", file_name: "绗?绔?浣滀笟棰?pdf", busid: 102, file_size: 85098, upload_time: 1793178437, uploader_name: "鏉庡鍗庤€佸笀" },
        { file_id: "f2", file_name: "绗簩绔?娉㈠嚱鏁板拰钖涘畾璋旀柟绋?pdf", busid: 102, file_size: 1090219, upload_time: 1793000000, uploader_name: "鏉庡鍗庤€佸笀" }
      ],
      folders: [{ folder_id: "dir1", folder_name: "寰€骞撮", total_file_count: 3 }]
    });
  if (action === "get_group_file_url")
    return ok({ url: `http://127.0.0.1:${server.address().port}/file?id=${body.file_id}` });

  res.writeHead(404).end(JSON.stringify({ status: "failed", retcode: 404, wording: "unknown action" }));
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const dest = path.join(os.tmpdir(), `qqfiles-test-${Date.now()}`);

const tools = [];
plugin.apply(
  { tools: { register: (tool) => tools.push(tool) }, get: () => undefined },
  { baseUrl: `http://127.0.0.1:${port}`, destDir: dest, token: "<请在此填写你的 OneBot token>" }
);

const exec = { signal: new AbortController().signal };
const run = async (name, args) => {
  const tool = tools.find((item) => item.name === name);
  const value = await tool.execute(args, exec);
  return { value, text: tool.output.render(args, value)[0].text };
};

console.log("tools:", tools.map((t) => t.name).join(", "));

const status = await run("qq_files_status", {});
console.log("\n[status]\n" + status.text);

const groups = await run("qq_files_groups", { query: "閲忓瓙" });
console.log("\n[groups]\n" + groups.text);

const list = await run("qq_files_list", { group_id: "930599350" });
console.log("\n[list]\n" + list.text);

const dl = await run("qq_files_download", { group_id: "930599350", names: ["浣滀笟棰?], limit: 5 });
console.log("\n[download]\n" + dl.text);

console.log("\ndest contents:", await fs.readdir(dl.value.dest).catch(() => []));
console.log("actions called:", [...new Set(calls)].join(", "));

const second = await run("qq_files_download", { group_id: "930599350", names: ["浣滀笟棰?] });
console.log("\n[download again] skipped:", second.value.skipped.length);

await fs.rm(dest, { recursive: true, force: true });
server.close();

