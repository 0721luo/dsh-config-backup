import assert from 'node:assert/strict'
import test from 'node:test'

import { apply, DEFAULT_CLAUSE } from '../index.js'

/** 最小 ctx 替身：只实现插件用到的 systemPrompt.section。 */
function fakeContext() {
  const sections = []
  return {
    sections,
    systemPrompt: {
      section(section) {
        sections.push(section)
        return () => {}
      },
    },
  }
}

test('注入一段 order=110 的独立段落，不参与变量插值', () => {
  const ctx = fakeContext()
  apply(ctx, {})
  assert.equal(ctx.sections.length, 1)
  const [section] = ctx.sections
  assert.equal(section.name, 'collab:gpt-review')
  assert.equal(section.order, 110)
  assert.equal(section.interpolate, false)
  assert.equal(section.text, DEFAULT_CLAUSE)
})

test('默认条款覆盖必审/可免、只读、版本绑定、降级与责任', () => {
  for (const keyword of ['免审', '独立质疑', '只读', '交付清单', '白名单', '降级链', '签认', '任务日志']) {
    assert.ok(DEFAULT_CLAUSE.includes(keyword), `缺少关键词：${keyword}`)
  }
})

test('config.clause 可覆盖默认文本，空白值回退默认', () => {
  const ctx = fakeContext()
  apply(ctx, { clause: '自定义条款' })
  assert.equal(ctx.sections[0].text, '自定义条款')

  const ctx2 = fakeContext()
  apply(ctx2, { clause: '   ' })
  assert.equal(ctx2.sections[0].text, DEFAULT_CLAUSE)
})
