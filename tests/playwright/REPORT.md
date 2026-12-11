# FlyLink Web Portal｜前端加载性能审计 第二阶段报告（Track B：真实浏览器）

- 审计对象：`gccltd/flylink-web-portal`，HEAD `7e5008635d217ae0f9915abf5ae391ad8fa21009`
- 审计时间：2026-12-11 06:00–06:40 UTC（14:00–14:40 CST）
- 审计方式：真实浏览器（Playwright + Chromium），本地构建实测。未改生产代码、未开 PR、未合并、未部署、未做真实支付/下单、未用任何真实账号登录。
- 第一阶段报告：`~/workspace/pgm-lanes/worker-cognito-verifier/web-load-audit-phase1-2026-12-11.md`

## 0. 结论先行（只写已核实的事）

1. **浏览器能用。** VM 内 `/opt/meta-chromium/chrome` 仍被 Hatch 策略拦截（第一阶段已证），但 `~/.cache/ms-playwright/` 的 chromium-1255（完整 Chromium）可直接启动，无需下载。本轮全部 88 个 Playwright 测试均为真实浏览器执行。
2. **88/88 通过，0 失败。** 4 个 logged-out/路由/网络 Mock 规格 + 1 个性能基线规格 + 1 个 Mock 会话规格，桌面（1280×800）与移动（390×844）双视口。
3. **未登录时所有 `#portal=<view>` 都是同一个登录壳。** 10 个真实视图（start/dashboard/usage/marketplace/orders/wallet/referrals/profile/settings/support）与非法 hash 全部渲染登录页，hash 保留、无页面异常、无 JS/CSS 加载失败。所谓“分视图基线”在未登录态下没有意义——数字几乎 identical 是符合预期的，不是测量错误。
4. **Mock 会话（合成空态数据，仅 page.route）能让 6 个门户视图真正渲染。** dashboard 与 profile 完整渲染空态；marketplace / orders / wallet / referrals 各自出现面板级 Error/Retry（余额、充值档位、流水、流量包列表、推荐奖励），且都有可点的重试按钮——错误态按设计工作，没有无限挂起。
5. **会话恢复 30 s 黑洞在 15 s  bound 内进入可重试的 Error 态**（实测约 16.3 s 含页面加载），与第一阶段静态结论（P1-02：业务接口无超时）形成对照：**登录恢复接口有 15 s 超时；业务接口（钱包/订单/商城/推荐）仍无超时**——后者未变，仍需修复；本轮只证明了恢复接口这一支。
6. **基线数字波动极大，阈值不能只看单次运行。** 同一视图 FCP 在三次运行里可差 4 倍（如桌面 dashboard 244 / 1080 / 284 ms），原因是 VM 共享 CPU（1.5 核）争用。报告给出三次运行的区间，CI 预算必须取多次中位数，不能取单次最优值。
7. **INP 未测。** INP 需要真实用户交互，实验室测不出来；本报告给 TBT，不拿 TBT 冒充 INP。

## 1. 环境与方法（可复现）

| 项 | 事实 |
|---|---|
| 源码 | 共享检出 `~/workspace/pgm-lanes/worker-cognito-verifier/web-mobile-scroll-2-2026-12-11/repo`（HEAD `7e50086`）**未动**；工作副本 `work-playwright/repo/` 为 rsync 复制（排除 node_modules/dist/.git），`node_modules` 为指向原检出的 symlink |
| 构建 | `npm run build:portal:web` 在工作副本内成功（tsc + vite，2.28 s）。产物：`assets/index-D_Nek9jc.js` **819,110 B**（gzip 237,170 B）、`assets/index-Cvo5fXwM.css` **685,840 B**（gzip 96,120 B）、另有 `assets/browser-hHbDgOpP.js` 23,460 B、HTML 2,555 B。比第一阶段头（5becc45：JS 811,907 B / CSS 677,305 B）**JS +7,203 B、CSS +8,535 B** |
| 服务 | `serve.mjs`（Node 静态服务器，`http://127.0.0.1:4173`）：`/web/*` → `dist-portal-web`，`/` 与深链 `/web/<view>` 返回 index.html（本地 SPA 回退，**生产无此回退，第一阶段 P1-05 的线上 404 依然成立**）；`/api/*` 返回 JSON 404（无后端）。构建产物用 `VITE_PORTAL_COGNITO_LOGIN_ENABLED=false`（默认，BWH 登录路径） |
| 浏览器 | Chromium 1255（`~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`），headless，`--no-sandbox --disable-gpu --disable-dev-shm-usage`。`@playwright/test` 1.57.0 的注册表期望 `chromium_headless_shell-1200`，与缓存的 `-1255` 不匹配，故 config 用 `executablePath` 直指缓存二进制；**未执行 `npx playwright install`、未下载浏览器** |
| 依赖安装 | 仅在 `work-playwright/` 内 `npm install playwright-core@1.57.0` 与 `@playwright/test@1.57.0`；仓库 `package.json` 未动 |
| 测量 | 页内 PerformanceObserver（LCP/CLS/longtask）+ `performance` navigation/resource timing；FCP/LCP/CLS/TBT 均为真实浏览器值。无节流（loopback 直连，非 Slow 4G）；每视图单次采样，三次运行取区间 |
| 登录态 | 无。未登录 Yi、未用任何真实账号。门户视图用合成 Mock 会话测（见 §5），会话恢复与水合端点全部 `page.route` 拦截 |

## 2. 测试结果：88/88 通过

最终完整运行：`npx playwright test`，**88 passed，0 failed**（3.6 分钟）。此前单规格运行亦全部通过（76/76 → 补 Mock 会话规格后 88/88）。

| 规格文件 | 内容 | 桌面 | 移动 | 结果 |
|---|---|---|---|---|
| `tests/views.logged-out.spec.ts` | 10 个真实视图 + 3 个非法 hash（`commerce`、bogus、空）+ 注册页 + 登录恢复错误态 | 15 | 15 | 30/30 通过 |
| `tests/routing.spec.ts` | 深链直入、刷新保 hash、back/forward、hash 无刷新切换、`/web/orders`、orders filter 参数 | 6 | 6 | 12/12 通过 |
| `tests/network-mocks.spec.ts` | 会话恢复 API 500 / 30 s 黑洞 / 空 200 / 非法 JSON / `{session:null}` / 恢复 pending 时表单先行渲染 / 全部图片 abort / 注册页 API 500 | 8 | 8 | 16/16 通过 |
| `tests/perf.baseline.spec.ts` | 每视图 FCP/LCP/CLS/TBT/请求数/字节数/加载耗时 + 截图 | 9 | 9 | 18/18 通过 |
| `tests/mocked-session.spec.ts` | Mock 会话下 6 个门户视图渲染 + 性能 + 重试按钮计数 | 6 | 6 | 12/12 通过 |

### 2.1 关键断言（逐条都是实测，不是推断）

- **每个 hash 视图未登录都渲染登录页**：`账号登录` 标题可见、hash 保留、`pageerror` 0、JS/CSS 请求失败 0。视图名以源码为准：`portal-browser-session.ts:131` 的 `VIEWS = start, dashboard, usage, marketplace, orders, wallet, referrals, profile, settings, support`。第一阶段任务书里的 “commerce” 在代码里叫 **marketplace**；`#portal=commerce` 是非法值，实测回退到默认视图且不崩溃（已在规格里覆盖）。
- **路由矩阵**：深链直入、刷新、back/forward 三连、hash 无刷新切换全部保持应用存活与 hash 一致；`/web/orders` 在**本地**返回 200（本地 SPA 回退），生产仍 404（P1-05 未变，见 §6）。
- **网络 Mock**：
  - API 500 → “暂时无法恢复登录，请检查网络后重试，或直接登录。”+“重试”按钮；点重试不崩溃。
  - 30 s 黑洞 → 约 16.3 s 出现同一错误态（含页面加载耗时），**未无限挂起**；15 s GET 超时 bound 得到行为验证（恢复接口，非业务接口）。
  - 空 200 / 非法 JSON → 同一错误态，且 `pageerror` 0（无未捕获异常）。
  - `{session:null}` → 干净登录页，**无错误横幅**。
  - 恢复 pending 10 s 时登录表单 5 s 内已可见（不是白屏等接口）。
  - 全部图片 abort → 登录页正常渲染，`pageerror` 0。
- **Mock 会话视图**（§5）：6 视图全部脱离登录页；dashboard、profile 完整空态渲染；marketplace/orders/wallet/referrals 出现面板级错误态与重试按钮（按钮数见 §5 表）。

### 2.2 失败

无。0 失败、0 flaky（三次完整运行均为全绿；性能数值波动见 §4，不属于测试失败）。

## 3. 性能基线（真实浏览器，本地构建，loopback 无节流）

基线文件：[baseline-2026-12-11.json](sandbox://workspace/pgm-lanes/worker-cognito-verifier/web-load-audit-phase2/work-playwright/baseline-2026-12-11.json)。下表为**第三次（最终）运行**值；每视图另有第一次运行值附在区间里，波动说明见 §4。

### 3.1 未登录态（每个 hash 视图 = 同一个登录壳）

| 视图 | 桌面 FCP / LCP / CLS / TBT | 移动 FCP / LCP / CLS / TBT | 请求数 | 总传输 |
|---|---|---|---|---|
| / （无 hash） | 352 / 380 / 0.0215 / 7 ms | 508 / 612 / 0 / 59 ms | 10 / 7 | 1,519,018 B |
| start | 404 / 600 / 0.0215 / 51 ms | 328 / 436 / 0 / 55 ms | 10 / 7 | 1,519,018 B |
| dashboard | 284 / 484 / 0.0215 / 18 ms | 340 / 460 / 0 / 48 ms | 10 / 7 | 1,519,018 B |
| marketplace | 520 / 612 / 0.0215 / 18 ms | 308 / 468 / 0 / 6 ms | 10 / 7 | 1,519,018 B |
| orders | 664 / 696 / 0.0215 / 58 ms | 328 / 468 / 0 / 11 ms | 10 / 7 | 1,519,018 B |
| wallet | 568 / 584 / 0.0215 / 13 ms | 364 / 556 / 0 / 40 ms | 10 / 7 | 1,519,018 B |
| referrals | 376 / 396 / 0.0215 / 0 ms | 340 / 460 / 0 / 41 ms | 10 / 7 | 1,519,018 B |
| profile | 244 / 376 / 0.0215 / 29 ms | 320 / 424 / 0 / 38 ms | 10 / 7 | 1,519,018 B |
| register | 288 / 288 / 0 / 3 ms | 328 / 328 / 0 / 14 ms | 8 / 5 | 1,518,354 B |

- 字节构成（每视图相同）：JS 819,418 B（含 23 KB browser chunk 与 HTML 引用）、CSS 686,140 B、图片 12,796 B（favicon 等）；总传输 ≈ 1.52 MB（未 gzip；gzip 后约 340 KB）。桌面 CLS 恒为 0.0215——登录恢复错误横幅出现时产生一次布局偏移；移动 CLS 为 0（横幅在首屏外或不触发偏移）；register 页 CLS 为 0。
- TTFB（navigation `responseStart`）：桌面 4–81 ms、移动 5–84 ms，loopback 本地服务，无参考意义（生产 TTFB 见第一阶段：0.47–0.79 s）。

### 3.2 Mock 会话态（门户视图本身，合成空态数据）

| 视图 | 桌面 FCP / LCP / CLS / TBT | 移动 FCP / LCP / CLS / TBT | 请求数 | 重试按钮数 |
|---|---|---|---|---|
| dashboard | 520 / 1,828 / 0 / 118 ms | 380 / 872 / 0 / 50 ms | 23 / 16 | 1 / 2 |
| marketplace | 532 / 1,528 / 0 / 91 ms | 296 / 296 / 0.0237 / 30 ms | 21 / 15 | 2 / 2 |
| orders | 268 / 848 / 0 / 15 ms | 324 / 324 / 0 / 47 ms | 21 / 15 | 2 / 2 |
| wallet | 232 / 628 / 0 / 2 ms | 300 / 300 / 0.0867 / 41 ms | 20 / 14 | 3 / 3 |
| referrals | 284 / 616 / 0 / 0 ms | 384 / 384 / 0 / 47 ms | 19 / 13 | 1 / 1 |
| profile | 264 / 832 / 0 / 7 ms | 296 / 296 / 0 / 39 ms | 17 / 11 | 0 / 0 |

- LCP 普遍晚于未登录态（dashboard 桌面 1,828 ms）：LCP 元素在水合完成后才出现，含一次额外 API 往返 + 渲染。**这是空态合成数据下的值，有真实数据时会不同**——只可作“视图能渲染、LCP 发生在水合后”的定性结论，不可作生产 LCP 预算。
- wallet 移动 CLS 0.0867 接近 0.1 阈值：三个错误面板依次出现造成偏移；同样只在合成错误态下观察到，需真实数据复核。

### 3.3 与第一阶段基线的关系

- 第一阶段只有 curl 级数字（JS 811,907 B、CSS 677,305 B、TTFB 0.47–0.79 s），FCP/LCP/CLS/TBT 全部未测。本轮补齐了真实浏览器值，但**测量对象不同**（本地 loopback vs 线上 Vercel），不能直接拼成“变快/变慢”的结论；生产 LCP 仍需在 Vercel 域名上实测。
- bundle 体积变化（5becc45 → 7e50086）：JS +7,203 B、CSS +8,535 B；P1-01（单 bundle 无分包）未变。

## 4. 波动警告（必读）

三次完整运行的同一指标差异极大，根源是 VM 共享 CPU（1.5 核）争用，不是应用不稳定：

| 指标 | 运行 1 | 运行 2（争用最重） | 运行 3（最终） |
|---|---|---|---|
| 桌面 dashboard FCP | 244 ms | 1,080 ms | 284 ms |
| 桌面 dashboard LCP | 320 ms | 1,704 ms | 484 ms |
| 桌面 orders TBT | 10 ms | 447 ms | 58 ms |
| 移动 wallet LCP | 720 ms | 2,240 ms | 556 ms |
| 移动 wallet TBT | 61 ms | 867 ms | 40 ms |
| 移动 profile LCP | 872 ms | 1,800 ms | 424 ms |

- 运行 1 的逐视图 JSON 保存在 `metrics-run1/`；运行 3（最终）在 `metrics/` 与 `baseline-2026-12-11.json`。运行 2 只留了聚合输出，未留逐视图文件。
- **结论：CI 性能预算必须用多次运行的中位数 + 宽容差，不能用单次值做通过/失败判定。** 在本机上，LCP 单次测量误差可达 ±1 s。

## 5. Mock 会话方法（可复现，无真实账号）

`scripts/mocked-session-probe.mjs` 与 `tests/mocked-session.spec.ts` 共用同一组 `page.route` Mock：

- `GET /api/portal/browser-session` → `{session: {sessionRef: 'portalctx_' + 'a'×64, transport: 'cookie', expiresAt: +1h, issuedAt: now, userRef: 'mock-user-0001', displayName: 'Mock User', authMethod: 'password', status: 'active'}}`（字段与 `readCookieSession` 的校验规则逐项对过：`portal-browser-session.ts:49-57`）
- `GET /api/portal/commerce/model` → `{commerceModel: 'legacy'}`；`GET /api/portal/access-requests/current` → `{items: [], accountEntitlements: []}`；`GET /api/portal/security/current` → `{security: {}}`；`GET /api/portal/payments/current` → `{payments: {orders: []}}`；其余 `/api/**` → `{}`。
- **一个实测坑**：Playwright 按注册的**逆序**匹配路由。第一次探针把 catch-all `**/api/**` 注册在最后，它优先命中并给 browser-session 返回了 `{}`，导致恢复失败、仍停留在登录页。把 catch-all 改为最先注册后，6 个视图全部渲染。此细节已写进探针脚本注释。
- 本地构建确认是 Cognito 关闭（bundle 内 `VITE_PORTAL_COGNITO_LOGIN_ENABLED:'false'`），所以恢复走 `browser-session` 路径；生产构建（`VITE_PORTAL_COGNITO_LOGIN_ENABLED=true`）走 Cognito 路径，Mock 形状不同，**本轮结论不直接适用于生产构建的登录流**。
- 渲染结果（截图已核对）：dashboard 完整空态（“未开通套餐”、流量/余额 “—”）；profile 完整（基本资料、安全状态）；marketplace 显示“流量包列表读取失败，请重试”；orders 显示“部分商城订单暂不可用 / 重试消费订单”“部分 Coins 充值订单暂不可用 / 重试充值订单”；wallet 显示“钱包余额加载失败 / 重试余额”“充值档位加载失败 / 重试”“钱包流水加载失败 / 重试流水”；referrals 显示“推荐奖励暂时无法加载，请稍后重试 / 重新加载”。这些错误态是**合成 `{}` 载荷触发的面板级降级**，证明各面板有独立的 Error/Retry 分支；不是生产故障。

## 6. 与第一阶段问题清单的对照（本轮新证据）

| 编号 | 本轮证据 | 状态 |
|---|---|---|
| P1-01 单 bundle 无分包 | 构建仍单 JS 819 KB + CSS 686 KB；`chunkSizeWarningLimit` 警告仍在 | 未变 |
| P1-02 业务接口无超时 | **只证了一半**：会话恢复接口 30 s 黑洞在 ~16 s 内进入 Error 态（15 s bound 有效）；钱包/订单/商城/推荐等业务接口仍无超时——**Mock 会话下各面板对 `{}` 是即时失败，不是挂起，挂起场景未测**（需对业务接口做延迟 Mock，见 §7） | 部分验证，未关闭 |
| P1-03 零性能观测 | 本轮补了 Playwright 规格 + 基线 JSON，但**未接入 CI**（本轮任务不含 CI 改动） | 部分推进 |
| P1-04 `/api/portal/security/current` | 未登录态不调用；Mock 会话下返回 `{security:{}}` 即水合成功。登录态真实表现仍需 Yi 或登录态验收 | 未验证 |
| P1-05 深链 404 | 本地 SPA 回退 200（仅本地服务器行为）；线上 `/web/orders` 404 未复测，本轮未改 `vercel.json` | 未变 |
| P2-03 首屏 hero 图 lazy | 未测（需登录态 dashboard 的 LCP 元素分析） | 未测 |
| P2-07 视图切换无滚动复位 | 代码已含滚动复位（`use-portal-navigation.ts:20-34`，第一阶段后新增）；未登录态下视图不切换，行为未实测 | 代码在，行为未测 |

## 7. 诚实缺口（未测 ≠ 通过）

1. **登录态真实数据未测。** 所有门户视图数字都是合成空态；真实套餐/订单/余额/推荐数据下的 LCP、CLS、TBT、长列表滚动均未知。P1-04 仍待登录态验收。
2. **生产域名未测。** 全部数字来自本地 loopback；Vercel 上的 TTFB、缓存头、gzip 传输与 LCP 需另跑一轮（同一套规格，把 `PW_BASE_URL` 指到 `https://web.flinkvpn.com/` 即可；注意生产构建是 Cognito 开启，Mock 会话形状不同，未登录规格可直接跑）。
3. **弱网未测。** 无 Slow 4G 节流；业务接口延迟/黑洞 Mock 未做（P1-02 的业务侧仍是 open 项）；加载中切换视图 / 加载中刷新未做。
4. **INP 未测。** 需要真实用户交互；TBT 不是 INP 的替代品。
5. **Lighthouse 未跑。** 未安装；本轮数字是原生 PerformanceObserver 值，无 Lighthouse 评分、无机会清单。
6. **多浏览器未测。** 只有 Chromium 1255；Safari/WebKit、Firefox、高 DPI、缩放均未测。
7. **弹窗未测。** 购买确认、充值收银台、改密、身份验证器绑定均需登录态 + 支付路径，未碰。
8. **n=1 且波动大。** 见 §4；基线应视为“首次可复现的测量”，不是性能承诺。

## 8. 交付物

- 规格：`work-playwright/tests/`（`views.logged-out.spec.ts`、`routing.spec.ts`、`network-mocks.spec.ts`、`perf.baseline.spec.ts`、`mocked-session.spec.ts`、`helpers/perf.ts`）
- 配置：`work-playwright/playwright.config.ts`（桌面 1280×800 + 移动 390×844）
- 基线 JSON：[baseline-2026-12-11.json](sandbox://workspace/pgm-lanes/worker-cognito-verifier/web-load-audit-phase2/work-playwright/baseline-2026-12-11.json)（18 条未登录 + 12 条 Mock 会话；逐视图原始 JSON 在 `metrics/` 与 `metrics-mocked/`，第一次运行在 `metrics-run1/`）
- 截图：`work-playwright/screenshots/`（36 张：每视图 × 桌面/移动，未登录 + Mock 会话；另含 6 张探针原图 `mocked-<view>.png`）
- 本地服务器：`work-playwright/serve.mjs`；Mock 会话探针：`scripts/mocked-session-probe.mjs`；聚合脚本：`scripts/aggregate-baseline.mjs`
- 测试报告 JSON：`work-playwright/test-results.json`（最终运行 88 passed）
- 未动：共享检出 `web-mobile-scroll-2-2026-12-11/repo`（只读 + rsync 源）；仓库 `package.json`；未读任何 STOP-* 回执；未触发执行风险检查。

## 9. 下一步建议（需 Yi 定，不在本轮内做）

1. 对业务接口（钱包/订单/商城/推荐）补延迟/黑洞 Mock，验证 P1-02 的业务侧超时缺失在行为上是否真会无限挂起。
2. 同一套规格指到 `https://web.flinkvpn.com/` 跑一轮生产基线（未登录部分可直接跑）。
3. 登录态验收（Yi 或登录态环境）：P1-04 真实水合、真实数据下的 LCP/CLS、长列表滚动。
4. CI 接入：把本轮规格放进 `load-audit` job，用多次运行中位数做预算（见 §4）。
