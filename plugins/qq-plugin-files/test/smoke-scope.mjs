import * as plugin from "file:///D:/ds_work/dsh-qq/plugin-files/lib/index.js";
const tools = [];
plugin.apply({ tools: { register: (t) => tools.push(t) } }, { baseUrl: "http://127.0.0.1:3000", token: "x", destDir: "D:\\qq" });
for (const [name, args] of [
  ["qq_files_list", { group_id: "957212885" }],
  ["qq_files_download", { group_id: "957212885", all: true }],
  ["qq_files_groups", {}]
]) {
  const tool = tools.find((t) => t.name === name);
  try {
    const v = await tool.execute(args, { signal: new AbortController().signal });
    console.log(name, "放行 ->", JSON.stringify(v).slice(0, 120));
  } catch (error) {
    console.log(name, "拒绝 ->", String(error.message).slice(0, 90));
  }
}
