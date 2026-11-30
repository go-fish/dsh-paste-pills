# dsh-paste-pills · 粘贴胶囊

**中文** · [English](#english)

DSH 的统一粘贴胶囊：任何粘贴进输入框的内容都变成一枚紧凑的内联胶囊，发送后在会话正文里保持胶囊形态；再配一条选区工具栏，统一处理引用与复制。

## 功能

**输入框（composer）**

- 文字、代码、链接、截图、图片、视频、音频、文件——八类粘贴内容统一成同一种胶囊：类型图标 + 专属配色，嵌在正文行内，不是孤立的附件行
- 悬浮预览：文字/代码显示内容摘要，图片/视频显示缩略图
- 点击胶囊打开大预览：文本可复制，链接可在浏览器打开，图片/视频全屏查看
- `Ctrl+Z` 整体撤销一枚胶囊；同名文件自动编号（`图 2 · image.png`）
- 引用文本统一为琥珀色胶囊（两侧一致），可一键移除

**发送后（transcript）**

- 胶囊形态保持：长文本/代码/引用折叠成小胶囊，模型仍读得到完整内容，点击可展开全文
- 图片以 `[图 N]` 标记呈现，点击打开原图；所有已发送胶囊支持悬浮预览

**选区工具栏**

- 右边栏文档预览里选中文字 → `❝ 引用 │ ⧉ 复制`：引用进输入框；纯文本按原样复制
- 正文（助手回复）里选中 → 同款工具栏**接管原生引用按钮**：`❝ 引用 │ 复制`，选中含 Markdown 形状（代码块、标题、链接等）时复制键变为 `</> 复制源码`，还原出 Markdown 源码

## 安装

**dsh CLI**

```sh
dsh plugin --profile <profile> add https://github.com/go-fish/dsh-paste-pills/archive/refs/tags/v1.0.0.tar.gz
```

`<profile>` 换成你的 profile 名（如 `desktop`、`web`）。同一条 `add` 命令也用于更新已装版本；安装或更新后重启 DSH。

**桌面版**

**插件**页面 → **添加插件**，粘贴上面的 tarball 链接（或本仓库的 GitHub 地址），安装与启用自动完成；装完重启 DSH。

无构建步骤、无运行时依赖。本地开发时可直接添加仓库目录。

## 已知边界

- 发送的正文**无法内嵌图片缩略图**（DSH 消息协议限制），以 `[图 N]` 标记代替，标记可点开原图
- 插件启用前的旧消息不回溯渲染为胶囊
- 表格与深层嵌套结构的 Markdown 源码还原会退化为纯文本
- 关闭插件后：粘贴回到 DSH 原生行为，正文引用按钮恢复为官方样式

---

<a name="english"></a>

# dsh-paste-pills · Paste pills

[中文](#dsh-paste-pills--粘贴胶囊) · **English**

Unified paste pills for DSH: everything you paste into the composer becomes one compact inline pill, sent messages keep the pill look in the transcript, and one cohesive selection toolbar handles quoting and copying.

## Features

**Composer**

- Text, code, links, screenshots, images, videos, audio and files — eight paste kinds, one pill: a per-type icon and color, embedded in the draft line instead of a separate attachment row
- Hover previews: text/code show a content snippet, images/videos show a thumbnail
- Click a pill for a large preview: copy text, open links in the browser, view media full-screen
- `Ctrl+Z` removes a whole pill in one undo; identically named files get numbered (`Image 2 · image.png`)
- Quoted text renders as one amber pill on both sides, removable in one click

**Transcript**

- Pills persist after sending: long text/code/quotes fold into small pills the model still reads in full — click to expand
- Images appear as `[Image N]` markers that open the original; every sent pill has a hover preview

**Selection toolbar**

- Select text in the document preview → `❝ Quote │ ⧉ Copy`: quote into the composer, or copy the selection as-is
- Select text in a reply → the same toolbar **replaces the native quote trigger**: `❝ Quote │ Copy`, and when the selection contains rendered markdown shapes (code blocks, headers, links…) the copy button becomes `</> Copy source`, restoring the markdown source

## Install

**dsh CLI**

```sh
dsh plugin --profile <profile> add https://github.com/go-fish/dsh-paste-pills/archive/refs/tags/v1.0.0.tar.gz
```

Replace `<profile>` with your profile name (e.g. `desktop`, `web`). The same `add` command updates an existing installation; restart DSH after installing or updating.

**Desktop app**

**Plugins** page → **Add plugin**, paste the tarball link above (or this repository's GitHub address); installation and activation complete automatically. Restart DSH afterwards.

No build step, no runtime dependencies. For local development, add the repository directory directly.

## Known limits

- Sent prose **cannot embed image thumbnails** (DSH message protocol limit); `[Image N]` markers stand in and open the original
- Messages sent before the plugin was enabled do not retro-render as pills
- Markdown source restoration degrades to plain text for tables and deeply nested structures
- With the plugin off: pastes fall back to stock DSH behavior and the transcript quote trigger returns to its native form

---

MIT License — see [LICENSE](LICENSE).
