# 04 - 设计规范（Design Specification）

> **状态**：已确认并冻结（Design Frozen）
> **冻结日期**：2026-12-09
> **确认人**：用户（选定方向 A：硬核运动仪表风 Athletic Studio，授权直接实施上线）

## 1. Product Design & Visual Direction
- **风格**：硬核运动仪表风（Athletic Studio）—— 参考 Nike Training Club / Strong / Apple Fitness 的精准运动仪器质感。
- **核心视觉语言**：深炭黑运动仪表盘（Hero Dashboard）+ 干净分层表面 + 高对比等宽数据排版 + 统一 `2px` 描边线性 SVG 图标 + 荧光绿（`#C8F169` / `#B8F135`）功能性高亮。

## 2. Design Tokens
### 浅色模式（Light）
- `--bg`: `#F2F4F3`（冷矿灰底）
- `--surface`: `#FFFFFF`（主卡片表面）
- `--surface2`: `#F6F8F7`（次级表面 / 输入框）
- `--ink`: `#111714`（主文字）
- `--muted`: `#5B6B62`（辅助文字）
- `--line`: `#DFE5E1`（1px 精细分割线）
- `--panel`: `#111614`（炭黑运动仪表盘底）
- `--panel-ink`: `#F2F7F4`（仪表盘主字）
- `--panel-muted`: `#8EA095`（仪表盘副字）
- `--accent`: `#0D6E43`（主交互绿）
- `--accent-ink`: `#FFFFFF`
- `--lime`: `#C8F169`（炭黑仪表盘与进度高亮色）
- `--danger`: `#C8372D`

### 深色模式（Dark）
- `--bg`: `#0B0E0D`
- `--surface`: `#141917`
- `--surface2`: `#1B221F`
- `--ink`: `#F2F7F4`
- `--muted`: `#8EA095`
- `--line`: `#25302B`
- `--panel`: `#070A09`
- `--accent`: `#C8F169`
- `--accent-ink`: `#0E1512`

### Typography & Spacing
- 系统无衬线字体栈 + 全局数字 `font-variant-numeric: tabular-nums`。
- 明确字号阶梯：仪表盘大数字 `32px / 800`、训练计时器 `58px / 800`、页面主标题 `26px / 800`、卡片标题 `18px / 800`、正文 `15px`、辅助信息 `12-13px`。
- 统一圆角体系：仪表盘 `22px`、卡片 `16px`、输入框/按钮 `12px`、胶囊 `999px`（拒绝千篇一律的大圆角）。

## 3. Information Architecture & Responsive Layout
- **移动端（< 768px）**：
  - 顶部紧凑品牌头（左侧日期+标题，右侧主题切换图标按钮）。
  - 底部固定原生感 3-Tab 导航栏（训练 / 计划 / 记录），带 22px 线性 SVG 图标 + 选中态指示点，适配 `env(safe-area-inset-bottom)`。
- **桌面端（>= 768px）**：
  - 最大宽度 `920px` 居中，导航自动转为顶部清晰分段切换条，部位卡片双列网格。
- **训练中专注模式**：
  - 隐藏底部 Tab 栏，聚焦顶部计时器、环形 SVG 休息倒计时、当前动作控制面板、底部固定大号「完成这一组」CTA。

## 4. Core Upgraded Components
1. **首页运动仪表盘（Hero Dashboard）**：
   - 上半区：本周训练次数、本周时长、本周总容量（kg）三列精炼排版。
   - 下半区：**周一～周日 7 天打卡轨道**（练过的日子以荧光绿实心圆点标记，今日加外环高亮，附带本周进度提示）。
2. **部位训练卡片（Part Cards）**：
   - 替换单字方块为**部位专属 24px 线性 SVG 图标**（胸/背/肩/腹/手臂）。
   - 显示动作数、总组数、上次训练时间；有记录时对最久未练部位显示「建议今天练」高亮标签。
3. **训练中 SVG 环形休息倒计时**：
   - 直径 `148px` SVG 进度环（`stroke-dasharray` 平滑递减）+ 居中超大倒计时 + 下一组预告 + `+30 秒` / `跳过休息` 按钮。
4. **记录页重构**：
   - 顶部深色累计统计卡（累计训练次数、总时长、总容量）。
   - 顶部精简操作条：`+ 补录训练` 与 `备份 / 恢复` 按钮，点击弹出 Bottom Sheet，主列表保持极度清爽。
   - 部位筛选胶囊 + 可展开明细卡片（含旋转箭头、每组重量×次数、总容量、删除）。
5. **计划页升级**：
   - 保留自定义编辑计划（增删改动作、恢复默认），优化列表分割线与上次重量标签排版。

## 5. Motion, States & Accessibility
- 克制微交互：按钮按压 `scale(.98)`、折叠箭头 `rotate(180deg)`、Tab 切换流畅无跳跃、环形倒计时平滑过渡；遵守 `prefers-reduced-motion`。
- 全量四态覆盖：Empty（引导去训练）、Active（进行中/暂停/休息）、Confirmation（删除/重置/结束二次确认）、Offline/NoStorage（提示条）。
- Anti-AI UI 规则：禁用紫蓝渐变、无意义发光、大面积毛玻璃、emoji 当图标。
