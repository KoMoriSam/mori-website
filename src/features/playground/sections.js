export const TEST_SECTIONS = [
  {
    id: "auth-states",
    label: "认证与门禁",
    title: "认证状态与门禁",
    description:
      "冻结并连续切换登录态、账户中心 Popover、公告加载态、阅读与后台门禁及封禁/安全提示。",
  },
  {
    id: "site-chrome",
    label: "全局外壳",
    title: "全局外壳与瞬态提示",
    description:
      "手动控制顶部提示条、Cookie 确认条、模块维护弹窗、认证回调通知与导航进度条。",
  },
  {
    id: "page-layout",
    label: "页面布局",
    title: "ContentPage 内容页",
    description: "检查通用内容页的面包屑、标题、徽章区与响应式布局。",
  },
  {
    id: "routing",
    label: "路由",
    title: "路由与导航",
    description: "检查站内路由跳转与当前路径信息。",
  },
  {
    id: "toast",
    label: "Toast",
    title: "Toast 通知",
    description: "检查通知类型、位置、持续加载，以及路由加载与打开失败提示。",
  },
  {
    id: "modal",
    label: "Modal",
    title: "Modal 弹窗",
    description: "检查弹窗按钮模式、关闭行为、回调与长内容独立滚动。",
  },
  {
    id: "announcement-modal",
    label: "公告",
    title: "公告弹窗",
    description: "检查重要公告摘要、三种语气详情与长正文滚动排版。",
  },
  {
    id: "markdown",
    label: "Markdown",
    title: "Markdown 渲染与样式测试",
    description: "切换标准排版和阅读器排版，按需挂载扩展，并编辑同一份 Markdown 即时预览。",
  },
  {
    id: "markdown-editor",
    label: "编辑器",
    title: "Markdown 编辑器",
    description:
      "预填全站支持的 Markdown 格式与参数，测试实时预览、源码模式、完整预览、形态切换与只读态衔接。",
  },
  {
    id: "comments",
    label: "评论区",
    title: "评论区",
    description: "切换评论状态、身份和宽度，预览 Markdown 并操作本地模拟评论。",
  },
  {
    id: "rss",
    label: "RSS",
    title: "博客 RSS 预览",
    description: "读取并预览当前生成的 rss.xml 频道信息、文章条目与完整正文。",
  },
  {
    id: "mobile-reader",
    label: "移动阅读",
    title: "移动端阅读器",
    description:
      "在独立移动视口中检查分页、滚动、触控操作、阅读控制与排版设置。",
  },
  {
    id: "number-controller",
    label: "控制器",
    title: "NumberController 组件",
    description: "检查数值控制器的步进、精度与边界。",
  },
  {
    id: "loading",
    label: "Loading",
    title: "Loading 与骨架屏",
    description:
      "手动冻结或定时预览加载指示器、阅读器骨架屏、后台状态提示与移动端换章遮罩。",
  },
  {
    id: "pagination",
    label: "分页",
    title: "Pagination 分页",
    description: "检查页码切换、跨边界事件、路由链接与移动端页码菜单。",
  },
  {
    id: "codeblock",
    label: "CodeBlock",
    title: "CodeBlock（带复制）",
    description: "检查逐行编号、长行滚动、代码高亮、纯文本回退与复制。",
  },
  {
    id: "to-top",
    label: "双向跳转",
    title: "悬浮按钮与双向跳转",
    description: "比较不同页面长度和滚动速度下的跳转方向。",
  },
  {
    id: "click-limit",
    label: "防连点",
    title: "useClickLimit 防连点",
    description: "检查点击次数限制、冷却与手动重置。",
  },
  {
    id: "image-load",
    label: "图片加载",
    title: "统一图片加载（ContentImage）",
    description: "检查全站统一图片骨架屏、裂图反馈、自适应容器尺寸与防高频退避重载。",
  },
  {
    id: "reader-share",
    label: "阅读分享",
    title: "阅读器分享卡片",
    description: "检查正文分享卡片的生成、长文截断、下载与系统分享回退。",
  },
  {
    id: "storage",
    label: "存储",
    title: "存储状态",
    description: "检查全局信息、阅读器设置、阅读状态与段评计数缓存。",
  },
  {
    id: "environment",
    label: "环境",
    title: "环境信息",
    description: "查看当前构建模式、设备与浏览器环境。",
  },
  {
    id: "api",
    label: "API",
    title: "API 测试",
    description: "检查章节、文章与段评/本章说计数接口的当前契约。",
  },
];
