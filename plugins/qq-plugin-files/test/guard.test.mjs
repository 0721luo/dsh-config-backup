// 静态守卫：证明这个插件里**不存在**向外发消息的能力。
// 跑法：node test/guard.test.mjs
// 它不测行为，只对源码做断言 —— 因为「不能发消息」这种承诺，靠跑用例是证不完的。
import * as fs from "node:fs";
import * as path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const files = [];
for (const entry of fs.readdirSync(path.join(root, "lib"))) {
  if (entry.endsWith(".js")) files.push(path.join(root, "lib", entry));
}

const failures = [];
const FORBIDDEN_ACTIONS = [
  "send_private_msg",
  "send_group_msg",
  "send_msg",
  "send_group_notice",
  "send_like",
  "set_group_ban",
  "set_group_kick",
  "delete_msg",
  "upload_group_file",
  "set_qq_profile"
];

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  for (const action of FORBIDDEN_ACTIONS) {
    if (source.includes(action)) failures.push(`${path.basename(file)} 里出现了禁用动作 ${action}`);
  }
}

// 白名单必须以只读前缀开头
const entry = fs.readFileSync(path.join(root, "lib", "index.js"), "utf8");
const match = entry.match(/const READ_ACTIONS = new Set\(\[([\s\S]*?)\]\);/);
if (!match) {
  failures.push("找不到 READ_ACTIONS 白名单");
} else {
  const actions = [...match[1].matchAll(/"([a-z_]+)"/g)].map((item) => item[1]);
  if (actions.length === 0) failures.push("READ_ACTIONS 是空的");
  for (const action of actions) {
    if (!action.startsWith("get_")) failures.push(`白名单里混进了非只读动作：${action}`);
  }
}

// 必须存在越权检查与审计
if (!/function assertGroup\(/.test(entry)) failures.push("缺少 assertGroup 越权检查");
if (!/function audit\(/.test(entry)) failures.push("缺少审计日志");
if (!/SCOPE_FILE/.test(entry)) failures.push("缺少任务授权文件读取");

if (failures.length > 0) {
  console.error("守卫失败：");
  for (const item of failures) console.error(` - ${item}`);
  process.exit(1);
}
console.log(`守卫通过：检查了 ${files.length} 个文件，没有发现任何发送动作；白名单全为只读；越权检查与审计都在。`);
