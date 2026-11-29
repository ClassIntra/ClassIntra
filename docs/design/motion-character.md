# 动效性格校准

## 方向

沿用用户已选的Apple风格：快速响应、连续衔接、轻微弹性，不做夸张弹跳或无意义的常驻晃动。本轮不改变布局、圆角、玻璃填色，也不碰桌宠、拾光和锁屏。

采用“页面柔和收敛、控件快速按下/轻弹释放”的分工；不采用所有元素统一大幅回弹，也不靠拉长全部时长制造顺滑感。Web参数是本项目的近似设计，不宣称为Apple官方物理参数。

## 实施与验收

- [x] 应用展开采用有界的阻尼采样，保持图标来源，不超过目标尺寸，不淡化玻璃祖先；页面推进/返回继续保持短行程。
- [x] 同一元素的动画被再次触发时从当前视觉状态衔接；旧结束事件不可清除新动画的状态。
- [x] 仅系统悬浮控件/返回和共享弹窗按钮：按下80ms、释放220ms轻弹；不覆盖游戏按钮、拖拽或受控位移。
- [x] 关闭动效、低性能及系统减动态下取消空间变化；保留既有无障碍与路由门禁。
- [x] 先失败测试后实现，检查真实浏览器中间帧、连续操作、按压和释放；完整测试、构建及本地服务产物核对。

写集限制为`page-motion.js`、`_system-ui.scss`及对应测试/证据，不重写全局动画体系。

## 验证证据

- 默认测试452项通过：logs/motion-character-tests.log。
- 真实计算器页面及共享返回钮：logs/motion-character-browser.log。展开采样按实际elapsed记录，缩放保持有界、祖先opacity=1；同元素中断前后scale一致；按下0.96，释放归1且无残留过渡。
- 三种降级均scale=1且运行过渡数为0。实际App watcher、聊天和天气生命周期回归：logs/motion-character-lifecycle.log。
- 构建及9001主JS/CSS哈希匹配：logs/motion-character-build.log、logs/motion-character-served.log。
- 静态审计仍为原113项历史告警，未修改检查器或增加豁免：logs/motion-character-static.log。
- 本机浏览器验证不等于Android平板真机帧率；没有更改用户的动画开关或性能偏好。

## 流畅性补充：减少无关控件刷新

继续按“流畅、好用、好看”检查实际操作时，确认独立玻璃按钮组的MutationObserver把状态文字变更和单个按钮重绘都当成整组变化。光学引擎自身已过滤无变化的重绘参数，本轮进一步减少宿主层的重复样式/几何读取，而非降低材质质量或继续修改视觉布局。

仅调整`floating-controls.js`及对应测试：按钮树增删仍完整扫描并释放移除的控制器；状态文字变化不碰玻璃；标签/class变化只刷新实际目标，同批记录去重；忽略自身接回背景层产生的新增通知，移除背景仍会恢复。Vue显式更新和主题/透明度生命周期沿用原逻辑。

八个真实光学按钮，各操作20次的实测：

| 操作 | 修复前refresh调用 | 修复后refresh调用 |
|---|---:|---:|
| 旁边状态文字更新 | 160 | 0 |
| 单个按钮标签重绘 | 320 | 20 |
| 单个按钮class重绘 | 160 | 20 |
| 按钮移除并重新插入 | 440 | 280 |

每个按钮始终恰好一层玻璃，标签/class更新不重建引擎，移除/销毁仍释放资源。该数据是减少重复工作的计数，不是帧率提升百分比或目标平板性能承诺。

证据：`logs/control-refresh-before.log`、`logs/control-refresh-after.log`；默认测试456项通过（`logs/control-refresh-tests.log`）；20页及滚动状态96张、市场16张碰撞与材质边界回归通过（`logs/control-refresh-pages.log`、`logs/control-refresh-market.log`）；聊天/天气/快速路由回归见`logs/control-refresh-motion.log`。构建及服务产物核对见`logs/control-refresh-build.log`、`logs/control-refresh-served.log`，差异检查见`logs/control-refresh-diff.log`。
