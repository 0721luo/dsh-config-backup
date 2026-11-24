import * as plugin from "file:///D:/ds_work/dsh-qq/plugin-files/lib/index.js";
const tools = [];
plugin.apply({ tools: { register: (t) => tools.push(t) } }, {
  baseUrl: "http://127.0.0.1:3000",
  token: process.env.QQ_FILES_TOKEN || "",
  destDir: "D:\\ds_work\\qq-files-download"
});
const tool = tools.find((t) => t.name === "qq_files_download");
const value = await tool.execute({ group_id: "930599350", all: true, limit: 200 }, { signal: new AbortController().signal });
console.log(tool.output.render({}, value)[0].text);
