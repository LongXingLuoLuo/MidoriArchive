# 设计系统与交互契约（UI Contract）

> 本文档为 MidoriArchive 前后台统一的视觉、组件与交互硬性契约。所有条目均为 Code Review 准入判据，违反任一「严禁 / 一票否决」条款的代码不得合入。

---

## 1. 技术基座、标准件与共享业务组件层

| 维度 | 强制选型与路径 | 合规标准 | 违规红线 |
| --- | --- | --- | --- |
| **组件库** | **`shadcn/ui`**（基于 Radix UI Primitives + Tailwind CSS v4），位于 `src/web/components/ui/` | 前后台 100% 共用同一套标准件，统一圆角、字号、间距与键盘交互 | 严禁手搓基础表单、弹窗、下拉、开关、日历或浮层控件 |
| **图标库** | **`lucide-react`** | 全站统一线宽（`strokeWidth={1.75}` 或 `2`），常用尺寸严格收敛于 `16px` / `18px` / `20px` | **严禁使用 Emoji 当作 UI 图标**；严禁杂乱手写业务 SVG 图标 |
| **通知反馈** | **`sonner`** | 根布局唯一挂载 `<Toaster />`，作为全局非占位轻提示（Toast） | 严禁自建通知队列或在页面流内塞入临时成功/失败提示条 |
| **视觉气质** | 干净、克制、工程级档案馆质感（参考 Vercel / Linear / GitHub 的信息清晰度） | 高信噪比，作品封面、进度与录播落点直接成为主体；日期、集数与时长启用 `tabular-nums` 等宽对齐 | **彻底去 AI 味**：零氛围光感渐变、零情怀营销 Hero 横幅、零 `01/02/03` 卖点卡、零装饰性副标题废话 |

- **UI 标准件基线清单（`src/web/components/ui/`）**
  - 统一消费 `Button`、`Input`、`Textarea`、`Select`、`Switch`、`Checkbox`、`Badge`、`Dialog`、`AlertDialog`、`DropdownMenu`、`Popover`、`Calendar`、`DatePicker`、`DateRangePicker`、`Skeleton`。
- **共享业务组件层（优先复用，严禁在页面内重复造轮子）**
  - **媒体基础层（`src/web/components/`）**：`CoverMedia`（16:9 封面响应式压缩 + 竖图虚化铺底 + 两级容错）、`UploaderAvatar`（B 站圆形头像 + 首字母回退）。
  - **前台领域层（`src/web/components/domain/`）**：`WorkCard`、`WorkDetailDialog`、`WorkDetailSections`、`RecordingCard`（横向列表 / 竖向网格双布局录播卡，含多源切换与分段直跳条）、`WatchlistRow`、`RecordingItem`、`StreamDetailDialog`、`ClipCard`、`ClipCollectionPanel`、`CoverBadge`、`BiliUser`、`StateView`、`Skeletons`。
  - **后台组件层（`src/web/components/admin/`）**：`AdminPageHeader`、`AdminWorkCard`、`InboxStreamRow`、`InboxVideoRow`、`AdminStateView`、`AdminConfirmDialog`。
  - **开发态实时画廊**：本地开发运行 `pnpm dev` 时访问 `/dev/components`（`DomainShowcasePage`，生产构建自动树摇剔除），可直接核对全部标准件与领域组件在亮/暗双主题下的表现。
- **动效与无障碍硬指标**
  - 状态过渡严格控制在 `120ms–200ms`（仅限透明度与微位移，禁用夸张弹簧动效与卡片悬停放大），遵循 `prefers-reduced-motion`。
  - 所有交互元素必须保留清晰的 `:focus-visible` 键盘聚焦环；纯图标按钮必须显式提供 `aria-label`。

---

## 2. 反馈与提示组件边界（绝不乱占界面）

任何运行态与操作反馈必须严格按表对号入座，严禁在文档流内插入横幅挤压页面布局：

| 触发场景 | 强制组件 | 合规行为约束 | 违规红线 |
| --- | --- | --- | --- |
| **操作成功 / 普通失败 / 已复制 / 状态切换** | **`Toast`（`sonner`）** | 视口角落浮出并自动消失，保持列表与表单零位移 | **严禁在页面内容流中插入占位 `Alert` 横幅把布局往下挤跳** |
| **危险 / 不可逆确认**（删除作品、删除场次、UID/BV 拉黑清理） | **`AlertDialog`**（或 `AdminConfirmDialog`） | 写明受影响对象与不可逆连带清理范围，确认按钮使用 `destructive` 语义态 | **严禁使用浏览器原生 `window.alert` / `window.confirm` / `window.prompt`** |
| **表单字段校验错误** | **字段下方单行红字** | 紧贴对应输入框下方渲染单行红字提示（`text-status-danger`），同步标记 `aria-invalid="true"` | 严禁堆砌表单顶部大错误块；严禁用 `Toast` 报单字段校验错误 |
| **整页首屏数据加载失败** | **页面内极简错误空态**（`StateView` / `AdminStateView`） | 内容区居中渲染 1 句客观失败原因 + 单一「重试」按钮 | 严禁留白屏、严禁抛原始堆栈文本或无限转圈 |
| **按钮提交中状态** | **当前按钮局部态** | 仅当前触发按钮切换 `disabled` + `Loader2`（`animate-spin`）图标微转 | 严禁锁死整页；严禁弹出全屏 Loading 遮罩 |

---

## 3. 容器与交互选型铁律

### 3.1 容器边界对照表

| 业务场景 | 强制容器 | 审查判据 |
| --- | --- | --- |
| **轻量新建 / 单项编辑 / 换图 / 换源 / 管理切片** | **`Dialog`** | 由 Radix 自动托管焦点循环（Focus Trap）、`Esc` 关闭、遮罩关闭与回焦，**严禁手写脆弱焦点逻辑** |
| **列表内预览作品详情与录播/切片双 Tab** | **宽幅居中 `Dialog`（`WorkDetailDialog`，`size="3xl" align="top"`）** | 保持 `/` 或 `/games` 列表筛选与滚动位置，同步 URL Query `?work=<slug>`，右上角提供跳 `/works/:slug` 独立页入口 |
| **查看单场直播详情、多源分段与课代表目录** | **宽幅居中 `Dialog`（`StreamDetailDialog`）** | 桌面端受控最大宽度与 `max-h-[85vh]`（头部固定、正文内部滚动），保持背后列表/日历滚动位置，同步 URL Query `?stream=<id>` |
| **2–5 个次级操作**（如归档、拉黑、删除、更多操作） | **`DropdownMenu` / `Popover`** | 紧贴触发按钮弹出，**严禁为极少选项开居中大弹窗** |

### 3.2 交互 4 铁律

1. **合并精简，禁拆无意义模式弹窗**
   - 同类入口合并在同一视图，消除“先选模式再开第二个弹窗”的冗余层级；仅在并列高频子集（如详情弹窗内的「录播与切片」或后台场次编辑右栏的「录播源 | 相关切片」）才使用干净的分段 Tab。
   - 后台建场标准范式：打开「从直播记录导入场次」直达 `live_sessions` 可搜列表（日期区间 + 标题过滤 + 多选导入），底部默认折叠「手动创建一场」兜底表单，**一窗闭环，绝不拆成两个独立建场入口**。
2. **能自动推断绝不让人手填**
   - **批量贴 BV**：自动拉取稿件标题、UP 主、封面与分 P 时长，支持同 UP 分段一键自动编号与缺段预填。
   - **贴空间链接**：自动提取纯数字 `UID` 并拉取缓存昵称与头像。
   - **搜作品**：选中外部条目自动带入横版 `cover_url`、竖版 `poster_url` 双图和总集数 `total_episodes`。
3. **筛选即时生效**
   - 分类、状态、`Switch` 开关与快捷标签点击立即生效；搜索框统一采用 `300ms` 防抖 + 回车直搜，**去掉多余的「搜索 / 查询」确认按钮**。
   - 前台筛选、详情弹窗与视图参数（`/`、`/games`、`/streams`）必须与 URL Query 双向同步。
4. **主操作最短路径**
   - 前台作品详情 `RecordingCard` **1 次点击**按精准落点直达 B 站观看（强制 `target="_blank" rel="noopener noreferrer"`）。
   - 后台「审核收件箱」**1 次点击**完成发布或归档，非毁灭性操作一律免除二次确认。

---

## 4. 加载态、空态与排版克制（反 AI 味清单）

### 4.1 加载态、空态与排版密度

- **加载态（`Skeleton` / `Skeletons`）**：严格匹配真实内容骨架（如 `16:9` 作品封面卡、录播卡、收件箱行），避免白屏闪烁和高度剧烈跳动。
- **空态（`StateView` / `AdminStateView`）**：结构固定为「克制的一句话客观说明 + 唯一有效行动按钮（如『清空筛选』）」；无后续动作时仅保留一句话说明，**禁写鸡汤或情绪修辞**。
- **版心与字阶克制**：主内容区受控最大宽度（`max-w-6xl`），单视图字号收敛在 4 档以内，优先通过字重与中性灰明度建立层级。

### 4.2 明确禁止的 AI 味反模式（Code Review 一票否决）

1. **禁止卡片嵌套超过 2 层**：严禁边框套边框再套大阴影（`画布 → 卡片/列表行` 即止，内部子块仅用留白间距或单条 `1px` `border-line` 弱分割线）。
2. **禁止在封面图上粘贴多个彩色角标**：封面右下角最多允许 0–1 枚中性磨砂徽标（`CoverBadge`），缺源告警态允许在右上角叠加 1 枚暖琥珀警示徽标；作品卡可按需在封面底沿叠加 `2px` 极细进度条；图上与图下信息严格去重。
3. **禁止单行堆砌超过 2 个彩色 `Badge`**：普通标签与常规分类一律采用低饱和中性灰底（`bg-surface-muted text-ink-secondary`）。
4. **禁止硬编码色值与裸调色板类**：严禁在业务代码中硬编码任何十六进制色值（`#...`）、`rgb()`、`hsl()`、`oklch()`，严禁直接使用 Tailwind 调色板类（如 `bg-emerald-500`、`text-zinc-400`）；所有颜色必须经 CSS Design Tokens 语义变量消费。

| 静态审查项 | 违规信号（命中即打回） | 合规替代 |
| --- | --- | --- |
| 原生阻塞弹窗 | `window.alert(` / `window.confirm(` / `window.prompt(` | `AlertDialog` / `AdminConfirmDialog` / `Dialog` |
| 裸调色板与硬编码色值 | `#([0-9a-fA-F]{3,8})`、`rgb(`、`bg-(emerald\|green\|slate\|zinc\|gray)-*` | `bg-canvas` / `bg-surface` / `bg-accent` / `text-ink` |
| Emoji 冒充图标 | JSX 按钮、导航、状态徽章中夹杂 `🎬` `🔥` `✅` `⚠️` 等字符 | `lucide-react` 对应图标（`16px–20px`） |
| 外链与防盗链缺失 | B 站外链缺 `rel="noopener noreferrer"` 或图片缺 `referrerPolicy="no-referrer"` | 复用 `CoverMedia`、`UploaderAvatar` 与标准外链封装 |

---

## 5. 核心页面骨架约束（前台与后台）

```text
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ MidoriArchive   影音(/) · 游戏(/games) · 直播记录(/streams) · 关于(/about) [☀/☾] [管理] │ ← 紧凑单行顶导 (48–56px)
├──────────────────────────────────────────────────────────────────────────────────────┤
│ [吸顶筛选栏 / 紧凑作品头 / 后台面板导航]  ── 零 Hero 横幅，首屏直入核心操作区             │
│ [主内容流：分域作品网格 / 录播与切片双 Tab / 直播列表或日历 / 收件箱扁平待审流]            │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- **顶导（`LayoutShell`）**
  - 极简单行 4 入口（`影音 /` · `游戏 /games` · `直播记录 /streams` · `关于 /about` + 右侧亮/暗双主题切换与低调 `/admin` 入口），高度紧凑（`48px–56px`）不占首屏。
- **分域双主页（`/` 与 `/games`）**
  - 打开直奔吸顶筛选栏与响应式 `WorkCard` 网格；点击卡片弹出 `WorkDetailDialog`（`?work=<slug>`），支持一键切入独立页。
- **作品详情（弹窗 `?work=<slug>` 与独立页 `/works/:slug`）**
  - 紧凑头部（`CoverMedia` + 标题/别称 + 状态与进度）+ **双分段 Tab**（「录播清单 / 游玩记录」|「相关切片」）。
  - 录播 Tab：弹窗内为横向 `RecordingCard` 列表，独立页为 3 列竖向 `RecordingCard` 网格（支持整卡直跳、多源单选切换、多段直跳条与缺段提示）；切片 Tab：复用 `ClipCollectionPanel`。
- **直播记录页（`/streams`）**
  - 列表 / 月度日历双视图切换 + 动态快捷标签筛选 + 即时搜索；点击场次弹出 `StreamDetailDialog`（`?stream=<id>`），内含「录播与目录 | 相关切片」双分段 Tab。
- **关于与致谢页（`/about`）**
  - 单列干净排版（`max-w-3xl`），依次展示初衷、`tracked_ups` 与 `contributors` 头像卡、合规与开放数据声明及 Opt-out 通道。
- **后台工作台（`/admin`）**
  - Notion 式极简工作区骨架：桌面端极轻浅灰左侧窄边栏 + 右侧纯净主画布（移动端退化为横向导航）。
  - 「审核收件箱」为紧凑单行表（`InboxStreamRow`）；「编辑场次」采用宽幅左右双栏（左栏场次信息 + 统一作品搜索与进度，右栏「录播源 | 相关切片」双 Tab，支持分段编排、`L0–L4` 落点与切片绑定）。

---

## 6. 色彩与主题纪律（基于三层 Design Tokens，亮/暗双主题）

### 6.1 三层 Token 链路与语义变量映射

严格遵循 `src/styles/tokens/primitive.css` → `src/styles/tokens/semantic.css` → `src/styles/tokens/component.css` 与 `src/styles/app.css`（`@theme inline`）三层结构，业务代码严禁跨层直读 `--raw-*` 原子变量：

| 语义角色 | Semantic CSS 变量 | Tailwind 语义类 | 准入边界 |
| --- | --- | --- | --- |
| **画布与表面** | `--bg-canvas` / `--bg-surface` / `--bg-surface-muted` | `bg-canvas`、`bg-surface`、`bg-surface-muted` | 页面底、卡片表面、中性灰底标签与骨架背景 |
| **文本层级** | `--text-primary` / `--text-secondary` / `--text-muted` | `text-ink`、`text-ink-secondary`、`text-ink-muted` | 标题正文（正文对比度 ≥ `4.5:1`）、次要元数据、弱提示 |
| **边框与分割** | `--border-subtle` / `--border-strong` | `border-line`、`border-line-strong` | `1px` 容器边界、行分割线、输入框常态边框 |
| **唯一主强调色** | `--accent-primary` / `--accent-soft` | `bg-accent`、`text-accent`、`bg-accent-soft` | 仅用于主按钮、当前选中态与聚焦环 |
| **状态语义色** | `--status-ok` / `--status-warn` / `--status-danger` | `text-status-ok`、`text-status-warn`、`text-status-danger` | 仅用于状态反馈、缺源警示与表单校验错误 |

### 6.2 亮色 / 暗色双主题与视觉降噪纪律

- **纯净黑白灰双主题基底**
  - 全站严格维护**亮色（Light）与暗色（Dark）两个主题**：亮色采用纯净白画布（`#ffffff`）+ 极轻浅灰次级底（`#f4f4f5`）+ 纤细浅灰边框（`#e4e4e7`）+ 深炭主按钮（`#18181b`）；暗色采用纯粹深黑画布（`#09090b`）+ `#111113`/`#18181b` 表面 + 半透明白细边 + 纯白主按钮；统一通过 `<html data-theme="...">` 驱动并同步 `color-scheme`。
  - **克制清透绿点缀**：奶绿/翡翠绿仅作为状态正常、进度条、在线小点等极克制点缀，绝不铺满大按钮或整页底色。
- **控件分寸与视觉降噪铁律**
  - 控件尺寸与圆角收紧至利落精致（`rounded-md`、`h-8 / h-9`），彻底去掉肥大套盒。
  - 按频率选控件：低频项（如同步来的时间/时长、录播落点）默认只读展示、按需展开微调；2–4 项状态用柔和胶囊直选；5+ 选项筛选才用轻量 `<Select>`；库内与外部作品搜索收口为单一入口。

---

## 7. 工程健壮性与前台纯净度铁律（高频 AI 踩坑补防）

1. **长文本截断与弹性防撑爆**：卡片标题强制 `line-clamp-2`，单行元数据强制 `truncate`，所有 Flex/Grid 内容子项必须加 `min-w-0` 防止把按钮挤出容器。
2. **图片固定比例与破图零容忍（防 CLS 抖动）**：封面与头像容器预设固定宽高比（`aspect-video` / `aspect-[2/3]` / 固定圆径）与浅底占位，`onError` 优雅回退为 `lucide-react` 极简图标或首字母占位。
3. **异步竞态取消与写操作防重入**：搜索、筛选与切换视图请求必须使用 `AbortController`（或请求序号守卫）丢弃过期响应；提交/发布/删除/拉黑 pending 期间锁定当前按钮防重入。
4. **语义导航与事件隔离**：站内跳转与 B 站外链必须使用真实 `<a>` / `<Link>`，严禁用 `<div onClick>` 冒充链接；卡片内嵌套切换按钮时清晰隔离事件，图标按钮热区不小于 `32px×32px`。
5. **移动端与窄屏防溢出**：最小 `390px` 视口下严禁整页横向滚动条；表单输入框字号在移动端不低于 `16px`。
6. **无刷新丢状态**：前台列表页的分类、状态、可用录播开关、搜索词、详情弹窗（`?work=` / `?stream=`）、视图模式与日历月份必须与 URL Query 双向同步。
7. **面向粉丝的前台零工程黑话**：公开页（`/`、`/games`、`/works/:slug`、`/streams`、`/about`）**严禁暴露任何开发阶段或底层技术词汇**（如 `Phase`、`S1/S2/S3`、`D1`、`延迟 Xms`、`API`、`Schema`、`MVP`）。

### 7.1 B 站图片响应式压缩与两级容错规范

- **存原图、渲染层动态变体**：数据库统一存不带 `@` 参数的 `https://` 原图；前端由 `src/shared/bilibiliImage.ts` 仅针对 `*.hdslb.com/bfs/` 与 `*.biliimg.com/bfs/` 静态图（`.jpg` / `.jpeg` / `.png` / `.webp` / `.avif`）按容器档位生成 `<picture>`（`<source type="image/avif">` → `<source type="image/webp">` → 原格式限宽 `<img>`），并强制附带 `referrerPolicy="no-referrer"`。
- **跳过条件**：自动跳过 `.gif`（保留动图）、带 `?query` 链接、非 `/bfs/` 路径及其他外站/站内相对路径，保持原样 `<img>` 渲染。
- **比例与裁切红线**：
  - **封面类（`CoverMedia`：`thumb` / `card` / `detail`；`WorkPosterThumb`）严禁追加 `1c` 裁切**：只用纯限宽 `@<w>w` 保持原图纵横比，避免服务端强裁为 16:9 从而破坏 `CoverMedia` 的竖图/方图自动检测（`naturalWidth / naturalHeight < 1.15` 时触发虚化铺底 + 居中完整展示）；虚化背景层固定使用 `@160w.webp`。
  - **圆形头像类（`UploaderAvatar`：`xs` / `sm` / `md` / `lg`）**：固定 1:1 展示，使用 `@<w>w_<w>h_1c_1s` 裁切。
- **两级容错回退**：优化变体加载失败（`onError`）时，先剥离 `@` 参数降级重试原图；原图再次失败才进入下一候选图（如 `posterUrl`）或回退为占位图标 / 首字母头像。
- **B 站 CDN 实测特性备注**：`live-key-frame` 等部分路径请求 `.avif` 时服务端会返回 `200 OK` 并自动降级输出 `image/webp`（主流浏览器可正常解码）；另支持 `@.avg_color` 返回主色 JSON（`{"RGB": "#..."}`），可供后续占位底色扩展复用。
