# 一级标题（全格式编辑器测试）

## 二级标题 {#custom-heading .hero}

### 三级标题

#### 四级标题

##### 五级标题

###### 六级标题

## 基础行内格式与段落

普通正文段落，用于检查实时预览的行高、字距、光标移动与选区表现。下面用两个行尾空格制造硬换行：  
这一行紧跟上一行，但仍属同一段落。

基础行内样式：**粗体 Bold**、_斜体 Italic_、**_粗斜体_**、~~删除线~~、==高亮文本（拖选此处核对反色选区）==、行内代码 `const answer = 42`、转义 \*不会变斜体\*。

扩展行内样式：上标 X^2^、下标 H~2~O、注音 {小森|コモリ} / {远方|yuǎnfāng} / {漢字|かん|じ}、属性提示 [悬停查看提示]{.tooltip data-tip="这是来自 data-tip 属性的提示文本"}、Emoji 短码 :smile: :tada: :warning:。

HTML 与 CSS 缩写提示（切至预览查看缩写下划线）。

*[HTML]: HyperText Markup Language
*[CSS]: Cascading Style Sheets

这是一段带块级锚点的段落，用于测试行尾锚点弱化显示。 ^demo-block-id

这是一段带自定义类名的签名样式。{.signature}

---

## 链接与 WikiLink

普通链接 [远方之森](/)、带悬停提示 [Markdown 指南](https://www.markdownguide.org/ "打开 Markdown 指南")、含空格链接 [示例文档](<https://example.com/a b>)、自动链接 <https://komori.cc/>、引用式链接 [查看文档][docs]、代码链接 [`vuejs/core`](https://github.com/vuejs/core)。

WikiLink 语法：[[关于僧伽罗语传统字体编码]]、[[关于僧伽罗语传统字体编码|自定义别名]]、[[#二级标题]]、[[#demo-block-id|跳转到块锚点]]。

独立行 GitHub 链接卡片（预览模式生效）：

https://github.com/vuejs/core

[docs]: https://www.markdownguide.org/

---

## 列表与 17 种任务状态

- 无序列表一级 A
  - 二级嵌套 A.1
    - 三级嵌套 A.1.1
- 无序列表一级 B

1. 有序列表第一步
2. 有序列表第二步
   1. 子步骤 2.1
      1. 三级步骤 2.1.1
      2. 三级步骤 2.1.2
   2. 子步骤 2.2
3. 有序列表第三步

全部任务状态（`[ ]` 与 `[x]` 可在实时预览中直接点击切换）：

- [ ] 未完成任务（点击勾选）
- [x] 已完成任务（文字淡化，含 **粗体** 与 `code`）
- [-] 已取消任务（淡化并带删除线）
- [/] 进行中
- [>] 已推迟
- [<] 计划中
- [?] 待确认
- [!] 重要 / 紧急
- [*] 笔记 / 备忘
- ["] 引用
- [l] 地点
- [b] 书签
- [i] 信息
- [S] 花费
- [p] 奖励
- [c] 待选

---

## 引用、告警块与折叠参数

> 普通引用第一层
>
> > 嵌套引用第二层
>
> ---
> 引用内分割线后的正文。

> [!NOTE] 自定义标题支持 **加粗**、`行内代码` 与 ==高亮==
> 标准说明块，检查左侧色条与基准行高是否稳定。

> [!TIP]+ 默认展开的可折叠提示块
> 带 `+` 折叠标记，标题尾部显示向下指示箭头。
>
> - 支持嵌套列表与 [x] 勾选语法

> [!WARNING]- 默认折叠的警告块
> 带 `-` 折叠标记（与工具栏折叠块按钮一致），标题尾部显示向右指示箭头。

> [!INFO]
> INFO 预设类型（星标图标）。

> [!IMPORTANT]
> IMPORTANT 预设类型。

> [!CAUTION]
> CAUTION 预设类型。

> [!SUCCESS]
> SUCCESS 预设类型。

> [!ERROR]
> ERROR 预设类型。

> [!DANGER]
> DANGER 预设类型。

> [!QUOTE]
> QUOTE 预设类型（中性灰）。

> [!SUMMARY]
> SUMMARY 预设类型。

> [!HINT] 自定义类型自动推断
> 非预设类型按关键词自动推断为提示色（success）。

---

## 代码块与标题参数

```js title="src/app.js"
// 双引号自定义标题 + JavaScript 图标（拖选此处核对代码块选区背景）
const greet = (name) => `Hello, ${name}!`;
console.log(greet("KoMoriSam"));
```

```ts {title='types/config.ts'}
export interface EditorOptions {
  mode: "live" | "source" | "preview";
  maxLength?: number;
}
```

```title="README（仅标题无语言）"
无语言标识但带自定义标题的代码块。
```

```vue
<template>
  <button type="button" class="btn btn-primary">点击</button>
</template>
```

```bash
pnpm check:structure
```

~~~python title="demo.py"
def fib(n: int) -> int:
    return n if n < 2 else fib(n - 1) + fib(n - 2)
~~~

```
未声明语言与标题的纯文本代码块。
```

```mermaid
flowchart LR
  Write[撰写实时预览] --> Source[源码模式]
  Write --> Preview[完整 Renderer 预览]
```

---

## 表格

| 左对齐 | 居中对齐 | 右对齐 | 行内格式混合 |
| :--- | :---: | ---: | --- |
| 常规单元格 | **粗体**与_斜体_ | 1,024 | `code`、~~删除~~、==高亮== |
| 转义竖线 \| 示例 | [示例链接](https://example.com) | -42.5 | 点击表格任意位置切回源码编辑 |

---

## 图片与媒体参数

带图注标题的标准图片（含尖括号 URL）：

![阅读器示例](</mock/article/images/reader-2.0.png> "标准图片自定义图注标题")

Obsidian Wikilink 图片（居中 + 图注 + 360px 宽度）：

![[/mock/article/images/sinhala-font-converter.png|center|居中图注（宽 360px）|360]]

Obsidian Wikilink 图片（左对齐 + 40% 宽度）：

![[/mock/article/images/gutian-conference-painting.png|left|左对齐 40%|40%]]

Obsidian Wikilink 图片（右对齐 + 260px 宽度）：

![[/mock/article/images/gutian-conference-site.jpg|right|右对齐 260px|260]]

本地 SVG（暗色主题自适应反色）：

![斯里兰卡历史阶段](/mock/article/images/sri-lankan-history-stages.svg)

行内图片混排：前文 ![[/mock/article/images/reader-2.0.png|24]] 后文，保持行内不换行。

---

## 数学公式与脚注

行内美元公式 $E = mc^2$、行内括号公式 \((a + b)^2 = a^2 + 2ab + b^2\)，以及防误解析公式 $P(A|B) = \{x|x>0\},\ a^b+c^d$。

单行块级公式：$$F(x) = \int_a^b f(x)\,dx$$

多行块级公式：

$$
\lim_{n \to \infty} \left(1 + \frac{1}{n}\right)^n = e
$$

这里是数字脚注[^1]与命名脚注[^note]。

[^1]: 第一条脚注说明。
[^note]: 命名脚注，包含 **粗体** 与 [链接](https://example.com)。

---

## 原生 HTML 与站内社交块

快捷键：<kbd>Ctrl</kbd> + <kbd>E</kbd> 切换源码模式，<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> 切换预览；行内标签：<u>下划线</u>、<small>小号文字</small>、<del>删除文本</del>、<mark>标记文本</mark>。

<details>
  <summary>原生 HTML 折叠块</summary>
  <p>在完整预览模式下可展开查看内容。</p>
</details>

> [!chat] **李焰老师** · 在线
>
> > **Mori** 19:30 · 已送达
> > 实时预览支持全部自定义参数了吗？
>
> > **李焰老师** 19:31 · 已读 · 👍
> > 支持了，切到预览或看右侧并排对照还能看到完整聊天卡片。

> [!moment] **Mori** · 刚刚 · 远方之森
>
> 编辑器全格式测试页已就绪，可以逐项体验实时预览、源码模式与完整渲染效果 :tada:。
>
> ❤️ 12 · 💬 2 · 🔁 3
>
> **评论**
>
> - **李焰老师** 19:32：渲染效果不错。
