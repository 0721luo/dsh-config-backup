// 假 OneBot 服务：只为验证「已挂载的插件」在离线状态下走完授权与过滤逻辑。
import * as http from "node:http";

const groups = [
  { group_id: 930599350, group_name: "2026年-量子力学", member_count: 79 },
  { group_id: 957212885, group_name: "风蓝之轻", member_count: 1200 }
];

const server = http.createServer(async (req, res) => {
  const action = (req.url ?? "/").slice(1);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  const ok = (data) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "ok", retcode: 0, data }));
  };
  if (action === "get_login_info") return ok({ user_id: 3532448504, nickname: "假服务" });
  if (action === "get_version_info") return ok({ app_name: "MockOneBot", app_version: "0.0.1" });
  if (action === "get_group_list") return ok(groups);
  if (action === "get_group_info") return ok({ group_id: body.group_id, group_name: "2026年-量子力学" });
  if (action === "get_group_root_files")
    return ok({ files: [{ file_id: "f1", file_name: "测试.pdf", busid: 102, file_size: 10 }], folders: [] });
  res.writeHead(404).end(JSON.stringify({ status: "failed", retcode: 404 }));
});

server.listen(3000, "127.0.0.1", () => console.log("mock onebot on 127.0.0.1:3000"));
