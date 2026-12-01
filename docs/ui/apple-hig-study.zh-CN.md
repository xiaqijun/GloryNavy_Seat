# Apple 人机界面指南研读

研读日期为 2026-12-01。按 Apple 官方 HIG 目录覆盖 6 个分类、158 个主题。以官方英文正文为基准，以下是中文摘要。文中每个主题均链接官方原文，SDK 参考、视频和外部资料可由官方页面继续查阅。 [Apple HIG 中文入口](https://developer.apple.com/cn/design/human-interface-guidelines/) · [Apple HIG 官方目录](https://developer.apple.com/design/human-interface-guidelines/)

## 贯穿各平台的设计原则

- **先确定用户要做什么。** 先排任务顺序，再决定内容和控件。常用操作就近，次要信息随当前对象展开。用熟悉的控件换取更少的学习成本。 [Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles) · [Layout](https://developer.apple.com/design/human-interface-guidelines/layout)
- **让操作范围容易判断。** 保持导航位置、当前选中项和筛选范围可见。区分页面、整个列表、选中记录及单条记录的操作。工具栏放常用动作，菜单收纳次要动作。 [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars) · [Split views](https://developer.apple.com/design/human-interface-guidelines/split-views)
- **信息形式服从比较与阅读任务。** 用表格比较多条记录，用详情展示证据或过程，用图表说明趋势和差异。标题、列名、单位和分组共同决定信息能否扫读。 [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables) · [Charting data](https://developer.apple.com/design/human-interface-guidelines/charting-data)
- **反馈与操作后果匹配。** 运行中的进度、成功结果和可纠正错误尽量就地显示。关键决策才使用模态。明确保存、关闭、取消与撤销的后果。 [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) · [Modality](https://developer.apple.com/design/human-interface-guidelines/modality) · [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo)
- **将可访问性纳入布局。** 让键盘、鼠标、触屏和辅助技术都能完成核心任务。文字增大、窗口缩窄、系统外观变化时，操作应仍可用。颜色、声音和动作反馈配合文字或形状使用。 [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) · [Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards) · [Motion](https://developer.apple.com/design/human-interface-guidelines/motion)
- **让系统材质服务层级。** Apple 的 Liquid Glass 主要出现在导航和控件层。正文、表格和长列表需要稳定的阅读表面，透明度变化、亮暗背景都要纳入可读性检查。 [Materials](https://developer.apple.com/design/human-interface-guidelines/materials) · [Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode)
- **在相应情境使用平台能力。** Mac 重视大屏并行、键盘和自由调整窗口。移动设备侧重快速触达和任务连续。电视、手表、驾驶和空间场景依据观看距离、可用输入及注意力重新安排。授权在确有任务需要时请求，并说明用途。 [Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos) · [Designing for iOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-ios) · [Privacy](https://developer.apple.com/design/human-interface-guidelines/privacy)

## 用于 SEAT 的设计判断

以下是结合 SEAT 业务对指南的应用建议。项目当前约定及页面实现见[通用设计规范](../ui-design-rules.md)与[主题](theme.md)。

| 界面或任务 | 可据此推导的排版与交互 |
| --- | --- |
| 工作台外框 | 桌面保留固定导航层级，内容顶端随页面换工具。列表和详情需要反复来回时在宽屏并排，窄屏切换为顺序浏览，返回保留选中项、筛选和位置。 |
| 军团运营 | 先呈现当前军团、统计周期和关键读数，再按待办、财务和战备等工作分组。把待处理事项放在可直接行动的位置，让趋势与排名各自明确单位、周期和数据范围。 |
| 审批与发放 | 首屏重点是可筛选的队列。行内展示申请人、类型、金额或奖励、状态。详情按证据、判断与交付组织，审批、发放和回退的动作随选中记录呈现。 |
| 合同与钱包 | 以可搜索、排序的紧凑表格浏览记录。金额右对齐并保留单位，编号可复制。把合同条目、交付凭证或流水细节放到稳定的详情位置。 |
| 福利与兑换 | 清楚区分浏览选项、提交申请与追踪进度。图像和舰船图标用于识别对象，数量、价格与交付状态用可比较的文字结构表达。 |
| 成员与设置 | 用列表导航与详情支持在不同角色间切换。字段按同一任务分组，说明及错误靠近对应输入，保存与取消属于当前作用范围。 |
| 通知与弹窗 | 常规成功反馈可用短通知。输入校验、部分失败和无法确认的结果保留在相关界面。需要用户选择或确认后果时才阻断，关闭后恢复触发位置的焦点。 |

审阅桌面页面时，可用三个问题检查排版是否真正改变了任务体验。

1. 用户能否快速回答当前在看哪个对象、哪个时间范围，以及下一步可以做什么？
2. 用户能否在列表中比较关键字段、打开详情后回到原筛选与位置，并在窗口变窄时完成同一个任务？
3. 键盘、深色外观、文字缩放及减少动态效果下，是否仍能读到状态、发现错误并完成操作？

原生组件用于理解交互语义。网页以浏览器的导航、语义结构、键盘和响应式能力实现这些体验。App Intents、Live Activities、表盘等章节说明各自平台上的能力与限制。 [Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos) · [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)

## 逐主题摘要

### 入门与平台

本分类共 9 个主题。 [Getting started](https://developer.apple.com/design/human-interface-guidelines/getting-started)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles) | 从人的真实任务出发，给人选择、状态反馈和纠错机会。熟悉的交互、清晰的表达、包容性与用心的细节共同建立信任。 |
| [Designing for iOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-ios) | 围绕移动中最高频的任务安排触控和重点内容，支持单手使用、方向变化、深色和文字缩放。 |
| [Designing for iPadOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-ipados) | 利用大屏呈现更多相关内容，同时适配多任务和窗口变化，兼顾触控、键鼠和 Apple Pencil。 |
| [Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos) | 利用桌面空间减少层层进入和弹窗，保持舒适的信息密度，并支持窗口缩放和高效的键盘操作。 |
| [Designing for tvOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-tvos) | 按客厅观看距离设计字体与焦点，简化遥控器路径，让媒体内容占据主视野。 |
| [Designing for visionOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-visionos) | 结合窗口、体量与不同程度的沉浸，适配眼手输入、透视和空间音频，重视舒适与可访问性。 |
| [Designing for watchOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-watchos) | 突出能一眼读懂的信息和短时操作，考虑佩戴、运动和低功耗情境。 |
| [Designing for games](https://developer.apple.com/design/human-interface-guidelines/designing-for-games) | 让玩家尽快开始，优先通过实际玩法教学，提供可读界面、合理默认值及跨设备输入适配。 |
| [Designing for iPhone Duo](https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo) | 内外屏与折叠姿态之间保持任务连续，随尺寸调整导航和布局，让各姿态都能完成任务。 |

### 设计基础

本分类共 18 个主题。 [Foundations](https://developer.apple.com/design/human-interface-guidelines/foundations)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) | 让界面易理解、可感知、可适应。检查文字缩放、对比度、颜色之外的状态提示、辅助技术和不同输入方式。 |
| [App icons](https://developer.apple.com/design/human-interface-guidelines/app-icons) | 图标首先要可辨认。设计清晰的中心轮廓与前景层，检查系统遮罩、不同外观和小尺寸。 |
| [Branding](https://developer.apple.com/design/human-interface-guidelines/branding) | 用一致的语气、重点色和细节表达品牌。标准控件保持熟悉，装饰服从用户正在读的内容。 |
| [Color](https://developer.apple.com/design/human-interface-guidelines/color) | 同一种颜色应有稳定含义。检查浅色、深色和高对比度，状态用文字或形状一同表达。 |
| [Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode) | 使用会随外观变化的颜色和图像，逐项检查文字、边界、叠层和高亮在明暗两种外观下的可读性。 |
| [Icons](https://developer.apple.com/design/human-interface-guidelines/icons) | 每个图标尽量只表达一个概念，使用熟悉轮廓，与邻近文字的视觉重量和对齐方式协调。 |
| [Images](https://developer.apple.com/design/human-interface-guidelines/images) | 准备适合目标屏幕的分辨率和色彩配置，在设备上检查裁切和视觉质量。分层图像要有明确的前后景。 |
| [Immersive experiences](https://developer.apple.com/design/human-interface-guidelines/immersive-experiences) | 让用户选择合适的沉浸程度，把全沉浸留给有明确价值的时刻，并提供进入和退出方式。 |
| [Inclusion](https://developer.apple.com/design/human-interface-guidelines/inclusion) | 使用平实、尊重的措辞和包容的呈现，检验不同文化与能力的人能否理解同一操作。 |
| [Layout](https://developer.apple.com/design/human-interface-guidelines/layout) | 按重要性排内容，用分组、对齐、缩进和逐步展开表达关系。随窗口、语言和字号适配，保持功能可达。 |
| [Materials](https://developer.apple.com/design/human-interface-guidelines/materials) | 用标准材质组织内容表面。Liquid Glass 主要承载导航与控制，透明材质需在不同背景和辅助设置下保持清晰。 |
| [Motion](https://developer.apple.com/design/human-interface-guidelines/motion) | 让动效解释反馈、空间关系或状态变化，保持短而明确，支持减少动态效果。 |
| [Privacy](https://developer.apple.com/design/human-interface-guidelines/privacy) | 在有明确用途时申请最小权限，说明收集内容及用途，并保护已经取得的数据。 |
| [Right to left](https://developer.apple.com/design/human-interface-guidelines/right-to-left) | 按阅读方向镜像导航与顺序控件。数值本身、实际方向和有方向含义的图形各按语义处理。 |
| [SF Symbols](https://developer.apple.com/design/human-interface-guidelines/sf-symbols) | 符号与字重和字号对齐，按语义选择渲染及动画。变量颜色用于表达程度变化，使用前核对授权。 |
| [Spatial layout](https://developer.apple.com/design/human-interface-guidelines/spatial-layout) | 把重要内容放进舒适视野，以有意义的深度线索区分层级，保留文本可读性与空间安全。 |
| [Typography](https://developer.apple.com/design/human-interface-guidelines/typography) | 先保证字号、字重和行距可读，再用少量字型建立层级，适配更大文字和语言差异。 |
| [Writing](https://developer.apple.com/design/human-interface-guidelines/writing) | 按当前任务选择直接、可行动的措辞，用一致术语说明结果、原因和下一步。 |

### 交互模式

本分类共 25 个主题。 [Patterns](https://developer.apple.com/design/human-interface-guidelines/patterns)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Charting data](https://developer.apple.com/design/human-interface-guidelines/charting-data) | 每张图回答一个主要问题，选择熟悉的图型，提供单位、清晰的比较基准及可访问的文字摘要。 |
| [Collaboration and sharing](https://developer.apple.com/design/human-interface-guidelines/collaboration-and-sharing) | 共享入口要容易找到，分享前明确对象和权限，协作开始后持续显示成员、访问状态和管理入口。 |
| [Drag and drop](https://developer.apple.com/design/human-interface-guidelines/drag-and-drop) | 预告拖放会移动还是复制，清楚标记目标及结果，并提供键盘或按钮方式与可撤销操作。 |
| [Entering data](https://developer.apple.com/design/human-interface-guidelines/entering-data) | 用已知数据、选择器和合适的输入方式减少输入。校验就地显示，错误后保留用户填写的内容。 |
| [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) | 普通进度与成功结果融入界面，关键问题明确说明影响和下一步，让辅助技术可以获知状态变化。 |
| [File management](https://developer.apple.com/design/human-interface-guidelines/file-management) | 保持文件命名、保存、预览和恢复路径熟悉可预测，让人清楚当前版本和工作是否安全。 |
| [Going full screen](https://developer.apple.com/design/human-interface-guidelines/going-full-screen) | 全屏留给聚焦体验，保留核心功能、退出路径和离开后的任务位置。 |
| [Launching](https://developer.apple.com/design/human-interface-guidelines/launching) | 尽快呈现可用内容，恢复上次位置和上下文，缩短装饰性的启动阶段。 |
| [Live-viewing apps](https://developer.apple.com/design/human-interface-guidelines/live-viewing-apps) | 直播优先展示内容和实时状态，频道切换及时反馈，观看中能便捷切换到其他内容。 |
| [Loading](https://developer.apple.com/design/human-interface-guidelines/loading) | 先提供可用区域，长任务显示合理进度和结果。分清读取中、数据为空和读取失败。 |
| [Managing accounts](https://developer.apple.com/design/human-interface-guidelines/managing-accounts) | 说明账号价值，把登录放在确需身份的环节，明确认证方式，并提供资料与账号管理路径。 |
| [Managing notifications](https://developer.apple.com/design/human-interface-guidelines/managing-notifications) | 按真实紧急程度投递，给用户类别和偏好控制，将打断留给当下值得处理的事件。 |
| [Modality](https://developer.apple.com/design/human-interface-guidelines/modality) | 在需要集中完成短任务或关键决策时使用模态。关闭方式明确，未保存工作有可预期的处理方式。 |
| [Multitasking](https://developer.apple.com/design/human-interface-guidelines/multitasking) | 用户切换窗口时保持上下文，区分可在后台继续的任务与需要暂停的活动，妥善处理系统打断。 |
| [Offering help](https://developer.apple.com/design/human-interface-guidelines/offering-help) | 按任务和当前状态提供简短帮助，指向可执行操作，详细说明有稳定的查找入口。 |
| [Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding) | 尽快让人实际操作，用适时提示或可选教学降低入门负担。 |
| [Playing audio](https://developer.apple.com/design/human-interface-guidelines/playing-audio) | 尊重静音、耳机、音量和音频路由，按场景处理媒体播放、系统打断和后台状态。 |
| [Playing haptics](https://developer.apple.com/design/human-interface-guidelines/playing-haptics) | 使用一致、短促、可关闭的触觉反馈，与视觉或声音配合表达动作结果。 |
| [Playing video](https://developer.apple.com/design/human-interface-guidelines/playing-video) | 用熟悉的播放控件，保留原始宽高比，并考虑字幕、输入设备和不同播放场景。 |
| [Printing](https://developer.apple.com/design/human-interface-guidelines/printing) | 把打印与预览放在相关任务旁，优先显示常用选项，解释设置之间的影响。 |
| [Ratings and reviews](https://developer.apple.com/design/human-interface-guidelines/ratings-and-reviews) | 在用户已体验价值后适时邀请评价，保持低频并避开正在进行的任务。 |
| [Searching](https://developer.apple.com/design/human-interface-guidelines/searching) | 让重要搜索入口明显，说明搜索范围，提供合适的建议和结果反馈，并保护搜索历史。 |
| [Settings](https://developer.apple.com/design/human-interface-guidelines/settings) | 给出合理默认值，常用任务选项放在操作附近，通用低频项集中管理，尊重系统偏好。 |
| [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo) | 明确显示将撤销的具体操作和结果，在流程允许时支持可靠的多步恢复。 |
| [Workouts](https://developer.apple.com/design/human-interface-guidelines/workouts) | 运动中突出关键读数和容易触达的控制，区分活动状态、记录缺口与事后总结。 |

### 界面组件

本分类共 64 个主题。 [Components](https://developer.apple.com/design/human-interface-guidelines/components)

#### 内容

本组共 4 个主题。 [Content](https://developer.apple.com/design/human-interface-guidelines/content)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Charts](https://developer.apple.com/design/human-interface-guidelines/charts) | 按读者要理解的关系选柱、线或点。刻度与下界要符合图形语义，同类数据比较时保持尺度一致。 |
| [Image views](https://developer.apple.com/design/human-interface-guidelines/image-views) | 仅展示图像时使用图像视图。叠加文字时确保对比度，动画序列保持相同的图像尺寸。 |
| [Text views](https://developer.apple.com/design/human-interface-guidelines/text-views) | 用于显示或编辑长文本及富文本。保持正文易读，允许选择有复用价值的内容，编辑时匹配输入类型。 |
| [Web views](https://developer.apple.com/design/human-interface-guidelines/web-views) | 在应用中嵌入网页时，按需要提供前进、后退和明确的页面边界，保留用户预期的浏览行为。 |

#### 布局与组织

本组共 10 个主题。 [Layout and organization](https://developer.apple.com/design/human-interface-guidelines/layout-and-organization)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Boxes](https://developer.apple.com/design/human-interface-guidelines/boxes) | 给关系紧密的少量内容提供共享容器，以间距和对齐表达分组，必要时用简短标题。 |
| [Collections](https://developer.apple.com/design/human-interface-guidelines/collections) | 视觉内容可用标准网格或行布局，文本型数据适合表格。网格要易选中，选中状态要清楚。 |
| [Column views](https://developer.apple.com/design/human-interface-guidelines/column-views) | 从首列的根层级逐列展开子项，末级可显示详情，允许用户按需调整列宽。 |
| [Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls) | 用靠近内容的展开控件隐藏次要信息，标注将展开的内容，保持展开前后的阅读关系。 |
| [Labels](https://developer.apple.com/design/human-interface-guidelines/labels) | 短小的静态文字使用易读字型和适当层级，允许复制编号等有用内容。 |
| [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables) | 用紧凑又易读的行展示文字型数据，提供明显的选择反馈，按任务支持排序或编辑。 |
| [Lockups](https://developer.apple.com/design/human-interface-guidelines/lockups) | 将封面、图标等视觉素材和相关信息作为一组呈现，保持组内尺寸及组间留白一致。 |
| [Outline views](https://developer.apple.com/design/human-interface-guidelines/outline-views) | 用可展开的首列呈现层级，其余列呈现平行属性。采用描述性列标题，按任务提供排序。 |
| [Split views](https://developer.apple.com/design/human-interface-guidelines/split-views) | 各栏持续标出通往详情的当前选择，宽屏并排呈现，窗口变窄时让内容顺畅收合。 |
| [Tab views](https://developer.apple.com/design/human-interface-guidelines/tab-views) | 把同一任务的相关内容分成有明确名称的标签，标签内的控件只作用于当前标签内容。 |

#### 菜单与操作

本组共 12 个主题。 [Menus and actions](https://developer.apple.com/design/human-interface-guidelines/menus-and-actions)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Activity views](https://developer.apple.com/design/human-interface-guidelines/activity-views) | 使用系统共享与操作入口，按当前内容提供相关的操作，自定义项使用简短清晰的名称。 |
| [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) | 使用人们认识的文字或图标，提供按下等交互反馈，突出当前页面最可能使用的主要动作。 |
| [Context menus](https://developer.apple.com/design/human-interface-guidelines/context-menus) | 只收录少量与目标直接相关的动作，对应操作在主界面也有入口。 |
| [Dock menus](https://developer.apple.com/design/human-interface-guidelines/dock-menus) | 选择可快速完成的高价值命令，并在应用内提供对应入口。 |
| [Edit menus](https://developer.apple.com/design/human-interface-guidelines/edit-menus) | 沿用复制、粘贴和编辑的系统交互，按当前选区调整命令，将自定义项靠近相关系统项。 |
| [Home Screen quick actions](https://developer.apple.com/design/human-interface-guidelines/home-screen-quick-actions) | 为常用高价值任务提供名称简短、图标熟悉的快捷入口，保持入口稳定且可预测。 |
| [Menus](https://developer.apple.com/design/human-interface-guidelines/menus) | 菜单项名称直接表明操作。保持平台约定，并明确哪些命令当前不可用。 |
| [Ornaments](https://developer.apple.com/design/human-interface-guidelines/ornaments) | 在 visionOS 窗口外围的稳定位置放常用控件或信息，兼顾可见性、与窗口的比例以及多个控件的平衡。 |
| [Pop-up buttons](https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons) | 在空间有限时呈现平级互斥选项，给出合理的默认值，并让人打开菜单前就知道它控制什么。 |
| [Pull-down buttons](https://developer.apple.com/design/human-interface-guidelines/pull-down-buttons) | 只放与触发按钮相关的命令，菜单长度适中，有助于理解时再显示标题。 |
| [The menu bar](https://developer.apple.com/design/human-interface-guidelines/the-menu-bar) | 沿用系统菜单和顺序，保持项目稳定，使用熟悉的图标和标准快捷键。 |
| [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars) | 只放当前任务相关的高价值操作，低频项可收入更多菜单。窄窗仍优先保留关键动作。 |

#### 导航与搜索

本组共 5 个主题。 [Navigation and search](https://developer.apple.com/design/human-interface-guidelines/navigation-and-search)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Path controls](https://developer.apple.com/design/human-interface-guidelines/path-controls) | 在窗口内容区显示当前位置和上级结构，让人能够沿路径跳转。 |
| [Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields) | 提供能提示可搜索对象的字段说明，适时呈现建议或即时结果，保持结果简洁。 |
| [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) | 按用户理解的分类组织导航，用熟悉的符号和清楚的选中态。内容较多时按组展开。 |
| [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) | 让标签栏承担平级主要区域的导航，保持位置稳定，控制标签数量以避免溢出。 |
| [Token fields](https://developer.apple.com/design/human-interface-guidelines/token-fields) | 用独立标记表达多个地址、标签或筛选值，支持确认、删除和建议，便于逐个编辑。 |

#### 呈现方式

本组共 8 个主题。 [Presentation](https://developer.apple.com/design/human-interface-guidelines/presentation)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Action sheets](https://developer.apple.com/design/human-interface-guidelines/action-sheets) | 在用户主动执行某个动作后，短暂提供与该动作相关的选项。标题和说明保持简洁。 |
| [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts) | 把警告对话框留给确需打断或判断的情况，清楚说明影响和可选操作。可撤销的常规动作优先提供反馈和撤销。 |
| [Page controls](https://developer.apple.com/design/human-interface-guidelines/page-controls) | 用清晰的位置指示表达有序页面及当前页，页数较多时选择更合适的导航方式。 |
| [Panels](https://developer.apple.com/design/human-interface-guidelines/panels) | 在辅助面板中呈现当前内容的检查属性或常用调整，名称简洁，操作足够简单。 |
| [Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers) | 将少量临时信息或操作锚定到触发控件，保持位置可预测，支持轻松关闭。 |
| [Scroll views](https://developer.apple.com/design/human-interface-guidelines/scroll-views) | 遵循熟悉的滚动手势和快捷键，让可滚动范围容易发现，避免同方向滚动区域嵌套。 |
| [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) | 适合与父页面直接相关、可集中完成的短任务。一次呈现一张，明确保存或取消。 |
| [Windows](https://developer.apple.com/design/human-interface-guidelines/windows) | 让窗口随尺寸和多窗口场景顺畅适配，按任务决定何时打开辅助窗口，保留系统窗口行为。 |

#### 选择与录入

本组共 11 个主题。 [Selection and input](https://developer.apple.com/design/human-interface-guidelines/selection-and-input)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Color wells](https://developer.apple.com/design/human-interface-guidelines/color-wells) | 让用户直接看到当前色值，以熟悉的系统颜色选择器完成修改。 |
| [Combo boxes](https://developer.apple.com/design/human-interface-guidelines/combo-boxes) | 在可编辑输入中提供相关候选与有意义的初始值，字段标签帮助用户预判选项范围。 |
| [Digit entry views](https://developer.apple.com/design/human-interface-guidelines/digit-entry-views) | 说明数字输入的用途，对验证码或 PIN 采用安全的数字输入。 |
| [Image wells](https://developer.apple.com/design/human-interface-guidelines/image-wells) | 让用户能替换、粘贴和恢复图像，提供与平台一致的复制粘贴命令。 |
| [Pickers](https://developer.apple.com/design/human-interface-guidelines/pickers) | 为中长选项列表提供按业务习惯排序的选择器，日期与时间粒度匹配任务。 |
| [Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls) | 用少量相近的选项改变同一对象、状态或视图，直观显示当前选中项。 |
| [Sliders](https://developer.apple.com/design/human-interface-guidelines/sliders) | 使用熟悉的方向和范围操作，必要时搭配可输入的精确数值与微调控件。 |
| [Steppers](https://developer.apple.com/design/human-interface-guidelines/steppers) | 明确增减所针对的值，适合小步调整。大范围可配合文本输入或快速步进。 |
| [Text fields](https://developer.apple.com/design/human-interface-guidelines/text-fields) | 用于短文本，提供可识别的字段名和格式提示。宽度符合预期长度，敏感值采用安全输入。 |
| [Toggles](https://developer.apple.com/design/human-interface-guidelines/toggles) | 用清楚的标签表示所控制的二元设置，并让两种状态在视觉上容易区分。 |
| [Virtual keyboards](https://developer.apple.com/design/human-interface-guidelines/virtual-keyboards) | 选择与内容类型匹配的键盘，必要时按动作改变回车键标签，自定义输入保持可识别的键盘反馈。 |

#### 状态

本组共 4 个主题。 [Status](https://developer.apple.com/design/human-interface-guidelines/status)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Activity rings](https://developer.apple.com/design/human-interface-guidelines/activity-rings) | 保持活动圆环的原有视觉和语义，仅展示个人的活动、锻炼与站立进度。 |
| [Gauges](https://developer.apple.com/design/human-interface-guidelines/gauges) | 给当前值和两端范围加简洁标签。按数据连续或分段的意义选表现形式，明确状态区间。 |
| [Progress indicators](https://developer.apple.com/design/human-interface-guidelines/progress-indicators) | 进度可计算时展示准确进度，未知时持续反馈活动，获得总量后切换为可量化进度。 |
| [Rating indicators](https://developer.apple.com/design/human-interface-guidelines/rating-indicators) | 让人易于设置或修改评分，采用易理解的星形或语义明确的符号。 |

#### 系统体验

本组共 10 个主题。 [System experiences](https://developer.apple.com/design/human-interface-guidelines/system-experiences)

| 官方主题 | 研读摘要 |
| --- | --- |
| [App Shortcuts](https://developer.apple.com/design/human-interface-guidelines/app-shortcuts) | 通过系统入口暴露少量常用任务，使用熟悉的词语，按任务提供参数及澄清路径。 |
| [Complications](https://developer.apple.com/design/human-interface-guidelines/complications) | 在表盘小空间呈现最值得一瞥的动态信息，适配尺寸类别，并深链到对应详情。 |
| [Controls](https://developer.apple.com/design/human-interface-guidelines/controls) | 把无需打开应用也有价值的动作放入系统控制入口，用语义清楚的符号呈现当前状态并及时更新。 |
| [Live Activities](https://developer.apple.com/design/human-interface-guidelines/live-activities) | 面向有明确起止的事件展示一眼能懂的实时进展，减少敏感信息与无关内容。 |
| [Notifications](https://developer.apple.com/design/human-interface-guidelines/notifications) | 消息简洁并明确事件，避免对同一事情反复通知。需要在应用中处理的错误在相关界面反馈。 |
| [Snippets](https://developer.apple.com/design/human-interface-guidelines/snippets) | 将系统交互结果浓缩为简短对话、视图或按钮，在有限空间中确保文字和行动易读。 |
| [Status bars](https://developer.apple.com/design/human-interface-guidelines/status-bars) | 尊重系统状态栏区域，沉浸媒体可临时隐藏，退出后恢复预期行为。 |
| [Top Shelf](https://developer.apple.com/design/human-interface-guidelines/top-shelf) | 在 Apple TV 顶层突出可直接进入的新内容或用户收藏，帮助快速继续观看与使用。 |
| [Watch faces](https://developer.apple.com/design/human-interface-guidelines/watch-faces) | 为可分享表盘展示预览，尽量覆盖设备组合，并妥善处理不兼容情况。 |
| [Widgets](https://developer.apple.com/design/human-interface-guidelines/widgets) | 聚焦一个容易理解的动态信息或快捷动作，将人直接带到相关内容。 |

### 输入

本分类共 13 个主题。 [Inputs](https://developer.apple.com/design/human-interface-guidelines/inputs)

| 官方主题 | 研读摘要 |
| --- | --- |
| [Action button](https://developer.apple.com/design/human-interface-guidelines/action-button) | 给操作按钮提供简短命名的核心功能，尽量在当前情境完成操作，并沿用系统教学方式。 |
| [Apple Pencil and Scribble](https://developer.apple.com/design/human-interface-guidelines/apple-pencil-and-scribble) | 尊重笔尖触屏即书写的预期，给直接反馈，让用户自由在触控和手写之间切换。 |
| [Camera Control](https://developer.apple.com/design/human-interface-guidelines/camera-control) | 给拍摄参数清楚的图标与名称，显示数值单位和重要刻度，给取景器留出控件空间。 |
| [Digital Crown](https://developer.apple.com/design/human-interface-guidelines/digital-crown) | 让数码表冠控制标准滚动或细查数据，随旋转速度更新界面，并按场景提供触觉反馈。 |
| [Eyes](https://developer.apple.com/design/human-interface-guidelines/eyes) | 把内容放在舒服的观看距离，使用有清楚反馈的标准组件，给用户多种输入方式。 |
| [Focus and selection](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection) | 沿用平台焦点样式，使焦点与已选状态易于区分，避免无交互时擅自改变焦点。 |
| [Game controls](https://developer.apple.com/design/human-interface-guidelines/game-controls) | 将虚拟控制放于易触达的位置，使用清楚的符号并提供按压的视觉或触觉反馈。 |
| [Gestures](https://developer.apple.com/design/human-interface-guidelines/gestures) | 支持人们熟悉的手势与及时反馈，为重要任务提供有形控件等替代操作。 |
| [Gyroscope and accelerometer](https://developer.apple.com/design/human-interface-guidelines/gyro-and-accelerometer) | 只在动作感知对任务有实际收益时使用，界面直接操纵主要保留给合适的游戏情景。 |
| [Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards) | 支持全键盘通行并保留标准快捷键，将少量自定义快捷键留给应用内高频任务。 |
| [Nearby interactions](https://developer.apple.com/design/human-interface-guidelines/nearby-interactions) | 依据相对距离与方向设计实物交互，提供连续反馈，帮助用户判断位置和接近进度。 |
| [Pointing devices](https://developer.apple.com/design/human-interface-guidelines/pointing-devices) | 遵循鼠标和触控板的标准操作及修饰键行为，提供键盘或其他输入也能完成的操作路径。 |
| [Remotes](https://developer.apple.com/design/human-interface-guidelines/remotes) | 使用熟悉的遥控器手势和 tvOS 焦点反馈，区分轻触与按压并减少误触。 |

### 系统技术

本分类共 29 个主题。 [Technologies](https://developer.apple.com/design/human-interface-guidelines/technologies)

| 官方主题 | 研读摘要 |
| --- | --- |
| [AirPlay](https://developer.apple.com/design/human-interface-guidelines/airplay) | 优先使用系统播放器，传输用户预期的内容及合适的清晰度，支持流送、镜像与远端播放控制。 |
| [Always On](https://developer.apple.com/design/human-interface-guidelines/always-on) | 降低非关键信息亮度，保留稳定布局与关键读数，隐藏敏感信息，让动效平顺停止。 |
| [App Clips](https://developer.apple.com/design/human-interface-guidelines/app-clips) | 为免安装场景提供可一次完成的核心任务或试用，步骤精简，尽量用原生流程。 |
| [Apple In-App Purchase](https://developer.apple.com/design/human-interface-guidelines/apple-in-app-purchase) | 先让用户看到产品价值，商品名称简明，购买前显示完整结算价格，并考虑支付可用性。 |
| [Apple Pay](https://developer.apple.com/design/human-interface-guidelines/apple-pay) | 按支持情况提供系统支付，使用官方按钮和品牌标记的正确变体，明确其对应的支付或设置用途。 |
| [Augmented reality](https://developer.apple.com/design/human-interface-guidelines/augmented-reality) | 在支持设备上给环境与虚拟对象留出空间，保持比例、摆放与环境反馈可信，适度结合声音和触觉。 |
| [CareKit](https://developer.apple.com/design/human-interface-guidelines/carekit) | 按具体任务设计护理步骤，说明需要的健康数据及理由，通过系统隐私设置管理共享。 |
| [CarPlay](https://developer.apple.com/design/human-interface-guidelines/carplay) | 围绕驾驶安全设计短操作，避免要求用户拿起或解锁手机。播放控制和状态反馈要直接。 |
| [Game Center](https://developer.apple.com/design/human-interface-guidelines/game-center) | 在游戏菜单提供易找到的系统入口，避免周围控件干扰，覆盖层出现时考虑暂停游戏。 |
| [Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai) | 让用户主动使用、查看和控制生成结果，考虑多样人群、风险与误差，并提供功能不可用时的可行体验。 |
| [HealthKit](https://developer.apple.com/design/human-interface-guidelines/healthkit) | 只请求本次需要的健康数据，清楚说明用途，通过系统管理授权，按规定语义呈现活动信息。 |
| [HomeKit](https://developer.apple.com/design/human-interface-guidelines/homekit) | 尊重住宅、房间、配件等关系以及多住宅情况，沿用系统设置流程，便于查看配件详情。 |
| [iCloud](https://developer.apple.com/design/human-interface-guidelines/icloud) | 保持内容最新，尊重用户的存储配额，在 iCloud 暂不可用时妥善保持任务可进行。 |
| [ID Verifier](https://developer.apple.com/design/human-interface-guidelines/id-verifier) | 区分现场出示和数据传输场景，提供明确的验证入口，只请求完成验证所需的信息。 |
| [iMessage apps and stickers](https://developer.apple.com/design/human-interface-guidelines/imessage-apps-and-stickers) | 选定一个主要的对话内场景，紧凑视图保留关键功能，复杂编辑在展开后进行。 |
| [Live Photos](https://developer.apple.com/design/human-interface-guidelines/live-photos) | 编辑兼顾整段动态内容，显示下载或可播放状态，分享给不支持的环境时提供静态照片。 |
| [Mac Catalyst](https://developer.apple.com/design/human-interface-guidelines/mac-catalyst) | 将 iPad 应用带到 Mac 时重新检查布局、键盘、拖放、多任务与多窗口流程，按桌面方式适配。 |
| [Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning) | 向用户交代反馈选项的含义及影响，仅在确有必要时邀请自愿反馈。 |
| [Maps](https://developer.apple.com/design/human-interface-guidelines/maps) | 地图重点与任务匹配，明确选中对象，聚合过密标记以保持可读。 |
| [NFC](https://developer.apple.com/design/human-interface-guidelines/nfc) | 给出简短易懂的靠近与扫描提示，按设备能力支持后台和应用内读取。 |
| [Photo editing](https://developer.apple.com/design/human-interface-guidelines/photo-editing) | 允许预览修改，取消时保护已有编辑，沿用照片宿主提供的控制区域。 |
| [ResearchKit](https://developer.apple.com/design/human-interface-guidelines/researchkit) | 尽早确认参与资格，先说明研究再获取同意，长同意书按易读主题拆分。 |
| [SharePlay](https://developer.apple.com/design/human-interface-guidelines/shareplay) | 提供适合多人同时参与的活动，易于从不同设备开始或加入。 |
| [ShazamKit](https://developer.apple.com/design/human-interface-guidelines/shazamkit) | 完成识别后尽快停止录音，由用户选择是否将识别结果存入 iCloud 曲库。 |
| [Sign in with Apple](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple) | 在账号能提供实际价值时引导登录，考虑连接现有账号，在电商流程中减少购买前的门槛。 |
| [Siri](https://developer.apple.com/design/human-interface-guidelines/siri) | 用用户惯用的措辞支持高频动作，返回与任务相关的结果，优先沿用系统响应。 |
| [Tap to Pay on iPhone](https://developer.apple.com/design/human-interface-guidelines/tap-to-pay-on-iphone) | 在交易前安排有权限的商户用户完成设置，并说明可用的支付类型及收款步骤。 |
| [VoiceOver](https://developer.apple.com/design/human-interface-guidelines/voiceover) | 为关键元素和有意义的图片提供替代描述，正确组织标题与图表数据，装饰内容对辅助技术隐藏。 |
| [Wallet](https://developer.apple.com/design/human-interface-guidelines/wallet) | 在恰当位置提供官方添加入口，关联票证可成组添加，用户可从应用直达对应票证。 |

### 目录说明

iOS 设计章节仍有使用旧路径 Spatial interactions 的链接。Apple 的章节变更记录记载，该主题现名为 Nearby interactions，已按现行目录收录。 [Nearby interactions 及变更记录](https://developer.apple.com/design/human-interface-guidelines/nearby-interactions?language=objc)
