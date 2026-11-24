import * as plugin from "file:///D:/ds_work/dsh-qq/plugin-files/lib/index.js";
const tools = [];
plugin.apply({ tools: { register: (t) => tools.push(t) } }, { baseUrl: "http://127.0.0.1:3000", token: "x", destDir: "D:\\ds_work\\qq-files-download" });
const list = tools.find((t) => t.name === "qq_files_list");
try {
  await list.execute({ group_id: "930599350" }, { signal: new AbortController().signal });
  console.log("!! 没授权却放行了");
} catch (error) {
  console.log("拒绝成功:", String(error.message).slice(0, 80));
}
