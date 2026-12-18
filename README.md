# 论证编译器

把中文论文初稿放进稿纸，逐句检查论断、查看引用、复核证据，再带走修改稿。首页可以直接粘贴正文，或导入 Word 和纯文本。首次使用默认在浏览器里检查。

[实现与验收](./项目实施方案.md) · [术语表](./GLOSSARY.md) · [界面组件与图标许可](./public/ui-licenses.txt)

## 在本机运行

安装 Docker 和 Docker Compose 后，在项目目录执行以下命令。首次构建需联网下载镜像和依赖。

```sh
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:3210/api/health
```

打开 [论证编译器](http://127.0.0.1:3210/)。默认只监听本机，未设置模型密钥也可以检查稿件、手动录入证据、按关键词查询题录和导出。执行 `docker compose down` 可停止服务并保留数据卷。

### 直接运行源码

使用 Node.js 24 和 npm。Node 需包含 `node:sqlite` 并支持直接运行 TypeScript 测试。

```sh
npm ci
npm run check
npm start -- -H 127.0.0.1 -p 3210
```

开发时用 `npm run dev` 打开 [开发地址](http://127.0.0.1:3000/)。开发服务器绑定回环地址。Windows 也可双击 `启动论证编译器.cmd`，启动器首次运行会安装依赖和构建，启用本机模型访问并打开 3210 端口。源码或锁文件更新后请重新安装依赖并构建。

### 本地英文摘要翻译（可选）

在运行源码的电脑上安装 Python 3.13，进入项目目录执行 `python scripts/setup-translation.py`。脚本使用独立的 Python 环境，安装 CTranslate2、SentencePiece 和 [Argos 英中模型](https://github.com/argosopentech/argospm-index)。首次安装要联网，模型包用固定的 SHA-256 值校验。若已下载该版本的模型包，可将它的路径作为脚本的第一个参数。

默认安装到 `.paper-data/translator`，该目录不进 Git。可用 `PAPER_TRANSLATOR_DIR` 同时设置安装与运行路径。默认 Docker 镜像不含 Python、翻译脚本和模型。未安装模型仍可查看原文并使用筛选。

在「关键词检索」展开「看摘要并核对」，点击「翻译成中文」。仅将当前英文摘要节选（最多 2400 字符）送往运行本项目的服务端。桌面启动时，服务端就是本机。译文不会保存为证据，数字、单位及专业词以原文为准。

### AI 语义检索（可选）

在项目根目录用 Python 3.13 运行 `python scripts/setup-semantic.py`。安装脚本使用独立环境，下载并校验 [多语种 E5 小模型](https://huggingface.co/Xenova/multilingual-e5-small) 和分词器（约 135 MB）。默认放入 `.paper-data/semantic`，可用 `PAPER_SEMANTIC_DIR` 指定目录。安装文件不进入 Git，默认 Docker 镜像未集成 Python 环境和推理脚本。

在「找证据 → 关键词检索」选择「AI 语义检索」，填入检索词并联网查询。原句会提交给运行本项目的服务端，仅用于离线向量比较。桌面版的服务端就在本机。检索词、领域和文献筛选条件发给文献库。填写检索词时请注意不要粘贴敏感原文。精确短语与语义检索互斥。

模型对本批候选的题名和摘要开头进行排序，兼顾原句与关键词，最多补充三篇用词不同的候选。候选仍须满足用户填写的领域和筛选条件。部分题录会显示语义相关的摘要原句，按索引提取，不代表支持结论。服务器忙碌、缺少依赖或模型报错时回退到关键词检索。

展开核对区后，规则按分句比对已识别的指标、方向、数字和单位，区分「降低了 20%」与「降低到 20%」，并提示缺失条件或以相关代替因果的情况。复杂分组、长句、代词、研究对象和适用范围仍需人工判断。使用 DeepSeek 智能检索时，模型判为支持的引文也会经过数值和条件复查，复查发现缺口则降为部分支持。

### 个人 PDF 文献库

1. 打开「PDF 文献库」或访问 `/pdfs`，批量导入可复制文字的 PDF。每篇上限 15 MB、120 页、20 万字。扫描件需先自行做 OCR。
2. 校阅时选中原句，进入「找证据 → PDF 文献库」。可搜短语、实验数值或用空格组合关键词，例如「自收缩 42.6%」。部分常用术语支持中英文匹配。
3. 对照原页，选取文字，按 GB/T 7714 核对作者、篇名和年份等题录信息。确认原文支持该句后保存。页码从 PDF 第一页开始计算，含空白页，可能与印刷页码不同。
4. 在「证据清单」按页码回查摘录。移除库内副本会保留稿件中的题录、摘录和定位信息。重新导入相同文件即可恢复回查。

文献库使用当前浏览器的 IndexedDB，按站点地址隔离，应用未另行加密。同一浏览器配置和站点下的正常稿件共用文献库，模拟环境使用独立的稿件库与 PDF 库。若暂时无法确认环境，文献库等待重新连接，避免误用不同环境的数据。清除站点数据会移除文献库，稿件备份只保存已引用的证据及其定位信息，不含 PDF 文件。请另存原件。

本机服务启动后，可运行 `node scripts/test-pdf-library.mjs` 在隔离的浏览器中用合成 PDF 验证搜索和回查。默认访问 `http://127.0.0.1:3210`，可设置 `PDF_TEST_ENGINE=webkit` 或 `PDF_TEST_ENGINE=firefox` 切换浏览器，使用默认 Chromium 时也可设置 `PDF_TEST_CHANNEL=msedge` 指定 Edge。

## 单机公网部署

使用有持久磁盘的服务器。此应用包含服务端路由、流式检索、文件处理和 SQLite，不支持纯静态托管。使用自备反向代理时参阅 [Next.js 自托管指南](https://nextjs.org/docs/app/guides/self-hosting)。

1. 让站点域名指向服务器，确认 80 和 443 端口可用。主机上只对外开放代理需要的端口。应用的 3210 端口保持绑定回环地址。
2. 执行 `cp .env.example .env.production.local`，为该文件设置仅部署账号可读写的权限。在文件中填写 `SITE_DOMAIN` 和 `SITE_ORIGIN`，如 `paper.example.org` 和 `https://paper.example.org`。域名不带协议，访问地址不带路径。使用随附的 Caddy 且客户端只能经过它访问应用时，设置 `TRUST_PROXY=1`。
3. 按需启用联网服务与访问码。下方使用的 `.env.production.local` 是服务器私有文件，勿提交到 Git。Compose 仅传递列在配置中的变量。构建参数仅包含公开站点地址。
4. 在项目目录启动服务。Caddy 管理 HTTPS 证书。部署后用实际域名替换下方示例并核对返回值。

```sh
docker compose --env-file .env.production.local --profile public config --quiet
docker compose --env-file .env.production.local --profile public up -d --build --wait
curl -fsS https://paper.example.org/api/health
curl -fsS https://paper.example.org/api/status
```

健康检查返回 `{"ok":true}` 表示配置和本地数据库可以使用。状态接口只显示运行方式与当前会话权限。二者都不会向付费服务发起测试请求。域名或分享卡片变更后重新构建。仅轮换密钥、访问码或配额时重新执行上面的启动命令，让 Compose 重建应用容器。

### 运维与回滚

- 使用 `docker compose --env-file .env.production.local --profile public ps` 查看就绪状态。若健康检查失败，先检查环境变量格式和数据卷权限，再看 `docker compose --env-file .env.production.local logs --tail=80 web`。避免记录 AI 请求正文、检索词、Cookie 和凭证。
- 应用以非 root 用户运行。`usage` 卷保存会话及配额，`certificates` 和 `caddy_config` 保存代理数据。切换版本请沿用同一 Compose 项目名，不要在更新时删除这些卷。保留上一版源码及对应锁文件，必要时用上一版在原项目名下重新构建。
- 自备代理需要保留原始 Host、传递协议并覆盖客户端提交的 `X-Real-IP`。使用多层 CDN 时先核实最终来源地址。保留流式传输及断开时的取消行为，避免过早终止最长三分钟的响应。参阅 [Caddy 反代和流式响应](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming)。
- 计数由同机 SQLite 事务更新。多个实例使用独立磁盘会产生独立限额。本配置面向单机，不适合把数据库放在跨主机网络文件系统上。

### Render 上的全站累计预算

默认保持免费功能。Render 上额外设置了独立的付费开关，即使保存了服务端密钥或设置了访问码，只要不设 `PAPER_PAID_AI` 或将它设为 `0`，DeepSeek 调用就会保持关闭。公开试用时保留 `PUBLIC_AI=0`，不设访问码。可在 Render 的 Environment 中单独设置 `OPENALEX_API_KEY`。不要把任何真实密钥写入仓库。

**累计 5 元仅针对本站发起的 DeepSeek 文本和独立搜索请求。** 所有访客、实例及部署版本必须共用同一账本。额度与访问码、API Key 和日期无关。每日次数限制另行生效。此规则不覆盖其他应用或供应商的消费、托管费及数据库费用。普通本机运行与原有自托管配置保持不变。

1. [Render 免费实例的本地磁盘会重置](https://render.com/docs/free)。启用付费功能前，在专用的持久化 Turso 数据库里执行一次 [初始化 SQL](scripts/init-budget.sql)。重复运行不会清空记录。应用没有建表、删除记录或重置预算的接口。
2. 仅在 Render 服务端填入 `PAPER_BUDGET_URL`（[Turso HTTPS 数据库地址](https://docs.turso.tech/sdk/http/reference)，以 `https://` 开头，域名以 `.turso.io` 结尾）和 `PAPER_BUDGET_TOKEN`（该数据库的专用读写令牌）。账本只记录随机请求号、金额和结算标记。查余额可运行 SQL 文件末尾的查询。不要换库、清表或回滚到缺少历史消费的快照。
3. 保持开关关闭，填入 `DEEPSEEK_API_KEY`，使用官方地址和 `deepseek-flash`，核对[最新人民币价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)。确认需要开放后，再设置访问码或明确选择公开调用，并将 `PAPER_PAID_AI` 设为 `1`。开启付费前先确认所有运行版本都已包含预算检查。回滚旧版本前移除付费密钥。
4. 账本缺失、写入失败或预算不足时拒绝新的付费请求。检索公开文献和本地校阅无需此账本。

应用以百万分之一元为单位，按高峰价和未命中缓存估算，输入和输出每百万 token 分别按 2 元和 8 元计算。每次调用（含重试）先按文本请求的 UTF-8 字节数加 2048 余量、最多 8192 个输出 token 预留费用，再按返回用量结算。独立搜索每次预留并扣除 0.005 元。响应丢失、取消、用量不明时保留预留，可能提前停用。价格调整、异常计量等可能造成估算偏差，不能保证供应商账单绝对不超过 5 元。

## 模型、访问码和用量

Docker 使用上面的环境文件。直接运行源码时，把 `.env.example` 复制成 `.env.local` 并重启。只在服务端设置密钥。

| 配置 | 行为 |
| --- | --- |
| `DEEPSEEK_API_KEY` | 留空时不显示 AI 检查。生产服务配置密钥后还需访问码，或显式设置 `PUBLIC_AI=1`。Render 另需上节的付费开关与账本 |
| `PAPER_ACCESS_CODES` | 多个随机访问码以英文逗号分隔，每个 20 至 128 个字符。设置后所有联网接口都需验证，包括关键词检索。无论有无访问码都能在浏览器内检查 |
| `PUBLIC_AI` | 默认 0。设置为 1 且不设访问码时，匿名用户可消耗模型额度。配置了访问码时仍需验证 |
| `DEEPSEEK_MODEL` | 默认 `deepseek-flash`。模型使用 JSON 输出，中文网页核对还使用 [DeepSeek 搜索接口](https://api-docs.deepseek.com/api/search/) |
| `OPENALEX_API_KEY` | 可选。匿名检索的可用性取决于外部服务，某一路来源不可用时页面注明缺失 |
| `DEEPSEEK_BASE_URL`、`OPENALEX_BASE_URL`、`CROSSREF_BASE_URL` | 默认官方地址。外部服务只允许 HTTPS，本机联调可以用回环地址。聊天接口路径和搜索接口路径由程序补全 |
| `MINUTE_LIMIT`、`DAILY_LIMIT` | 默认每分钟 20 次、每 UTC 日 40 次业务请求。编译、核对引用分开计数。格式有效但业务参数不合格的请求也可能计入。设置为 0 将拒绝该类请求 |
| `SITE_DAILY_LIMIT`、`PROVIDER_DAILY_LIMIT` | 默认全站每日 1000 次业务请求、500 次模型及 DeepSeek 搜索调用。多次检索和重试分别计入。次数并非金额，预算还需在供应商侧管理 |
| `TRUST_PROXY` | 默认 0，忽略转发头。配置访问码后按码计数，无访问码时所有来源共用限额。设为 1 后匿名请求按代理写入的来源地址区分 |
| `PAPER_DATA_DIR`、`APP_PORT` | 源码运行默认 `.paper-data`。容器固定写入 `/app/data`，Compose 默认映射主机回环端口 3210 |
| `ALLOW_FAKE_IP` | 仅本机开发可为特殊代理开启。生产环境强制关闭 |

为每位使用者生成独立随机码。不要把访问码放进网址。访问码验证成功后使用有效期为七天的 HttpOnly 会话 Cookie。更换或删除某个访问码并重启后，对应旧会话失效。页面底部可退出当前联网会话。

```sh
node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"
```

## 稿件与数据

- 稿件按当前站点地址保存在浏览器 IndexedDB 中。检查方式、批注、候选文献、选用证据和未应用的全文编辑分别随稿件保存。不同浏览器、端口或设备之间不会自动同步。刷新时未完成的写入会暂存到当前标签页。存储被禁用时请在离开前下载。
- 从「我的稿件」里选择「下载备份」，可在其他设备导入完整校阅记录。备份为未加密的 `.paper.json`，导入上限 32 MB。恢复时新建副本。浏览器清理、隐私窗口关闭或设备损坏可能使本地稿件无法找回。
- 「发表年份」支持近 3、5、10 个自然年（含当年）。选择「自定义年份」可输入起止年份，允许只填一端。更改年份、类型会立即筛选本批结果，重新联网查询会把筛选条件传给两库。指定年份时剔除年份未知的记录。筛选会议论文时，同时查找 [OpenAlex 的会议论文与文章类型](https://help.openalex.org/data/work-types/)，仅将会议来源的文章与明确标为会议论文的记录归入结果。类型依赖题录元数据，明确写明综述的题名单独归类，不能代替对研究设计的核实。
- 关键词检索可以直接填研究问题。页面会预览实际查询，支持部分专业术语的中英文扩展。推荐领域只在本机调序，点选或填写后才参与联网和筛选。每篇稿件保留上一次手动使用的非空领域，随稿件备份恢复。
- 展开候选文献的核对区，可浏览文献库摘要的前 2400 个字符，或粘贴原文替换摘要进行比对。程序提示部分实验条件和测量值是否出现，并对可识别的指标和方向作初步比对。请查阅原文核实指标、组别和比较基准。未出现也可能因摘要不全。确认选用后，个人摘录和页码保存在证据清单。
- 本地检查不发送正文。关键词检索仅向 Crossref 和 OpenAlex 发送所选年份、类型和页面列出的检索词（含主动填写的领域、点选的词和自动扩展词），默认由浏览器结合原句排序。选择 AI 语义检索后，原句另交本站离线模型。AI 编译会把整篇论文作为背景发送给模型，逐章编译时每章都会带上全文。引用核对和智能检索会向外部服务提交题录、检索词或所选论断。在智能检索中上传的 PDF 文字会提交给模型。个人 PDF 文献库的导入、检索和摘录均在浏览器内完成。
- 下载 Word、LaTeX、复核清单和备份均在本机完成。选择「在 Overleaf 打开」会把全文发送给 Overleaf。更多细节见站点的「数据与隐私」页。

## 校阅范围

标题、节标题、每条文献分别占一行。文末列表前单独写「参考文献」。支持 `.docx` 和 UTF-8 编码的 `.txt`，也可以直接粘贴。示例稿可直接校阅，其中第 [3] 条刻意保留了未补全的出处。

全文背景最多 6 万字，按节和每组 6000 字、160 句分组。每组最多核对 40 篇文献、500 处关联，AI 最多返回 20 条论证提醒。单个 Word 或 PDF 文件上限 15 MB。单篇 PDF 最多 120 页和 20 万字，需包含可复制文字。只读取可访问的全文。

本地规则可能漏报或误报。查到题录只说明存在记录。引用支持关系、摘录语境及页码请对照原文确认。Word 和 LaTeX 重新排版，不保留图片、表格、脚注和尾注，请保留原稿。LaTeX 采用 `ctexart` 和 Fandol 字体，可用 XeLaTeX 编译。

## 验证

```sh
npm ci
npm run check
npx playwright install chromium webkit firefox
npm run test:browser -- chromium
npm run test:browser -- webkit
npm run test:browser -- firefox
docker build -t paper-check:local .
npm run test:container
```

浏览器测试启动独立生产进程、临时 SQLite 数据库与本地替身服务。检查自动保存、备份、撤证、重试、导出、跨标签冲突、键盘操作和多尺寸布局。Chromium 还运行 axe-core。设置 `PAPER_SHOTS` 可保存截图。容器测试只发布回环端口，验证授权、健康检查、重启持久化及注销，完成后清理测试容器和临时卷。

安装两个可选模型后，可另行运行 `node scripts/test-models.mjs`。该测试使用固定题录和合成摘要，检查本机语义排序、原句定位和英译中数值保留。

这些测试不使用真实模型密钥，不能据此评估付费模型的质量和成本。人工联调时可用 `npm run mock`，按终端输出启动开发服务器。该模式使用独立的稿件库和 PDF 库，只接受本地替身地址。
