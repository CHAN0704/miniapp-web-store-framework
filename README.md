# 微信小程序 + H5 数字商品商店框架

一个可本地开发的数字商品商店参考项目。同一套 Taro + React 代码构建微信小程序和 H5；React + Vite 提供独立后台；NestJS + Prisma + SQLite 提供 API。新建数据库不包含用户、订单、商品数据或预设管理员。图片为占位，条款及隐私页为示例提示，不适合直接上线。

## 本地开发

使用受支持的 Node.js LTS（推荐 22）和 npm，每个子目录分别执行 npm ci。以下为 PowerShell 示例。

### API

1. 进入 server。将 .env.example 复制为 .env，把 JWT_SECRET 填为自行生成的至少 32 字符的随机值。不要提交 .env。
2. 执行 npm run prisma:generate、npm run prisma:push 和 npm run dev。默认只监听 127.0.0.1:3000；检查 GET /health。
3. 如需后台账号，设置进程环境变量 BOOTSTRAP_ADMIN_USERNAME 和 BOOTSTRAP_ADMIN_PASSWORD，然后运行 npm run admin:create。使用独立强密码；创建后清除这两个环境变量。该命令不会重置现有账号。

### 微信小程序

在 miniprogram 运行 npm ci 和 npm run build，输出 dist-weapp/。在微信开发者工具导入 miniprogram/；其中 project.config.json 的 touristappid 为占位。真机或发布前，自行配置 AppID 和微信允许的 HTTPS 请求域名。构建前设置 TARO_APP_API_BASE 为可达的 API 基址（包含 /api）。如启用后台 WebView，还需设置 TARO_APP_ADMIN_LOGIN_URL 并在微信配置业务域名。

### H5

在 miniprogram 运行 npm run dev:h5（本地）或 npm run build:h5（产物 dist-h5/）。本地客户端默认请求 http://127.0.0.1:3000/api。部署时在构建前设置 TARO_APP_API_BASE，并在服务端配置允许的 H5 来源；子路径部署可通过 TARO_APP_PUBLIC_PATH 指定静态资源前缀。

### 管理后台

在 admin 运行 npm ci、npm run dev，默认端口 5173。生产静态构建执行 npm run build，输出 dist/，默认基址 /admin/。反向代理时把 /api 和 /uploads 转发到 API；后台页面请求应回退到其 index.html。

## 联调边界

真实支付、短信、邮件、微信授权以及第三方 AI 出站请求默认关闭。适配器保留为显式配置的接入点，不随范例启用。公开商品可匿名浏览；未启用验证渠道时不能体验完整注册和找回密码流程。请勿用真实个人资料、商户证书或生产凭据测试。未进行微信真机、真实支付和第三方服务联调；依赖升级、权限审计和上线合规仍需自行完成。

## 许可

自有源码及本项目新制占位图采用 MIT，见 LICENSE。第三方依赖及其中素材继续适用各自的许可证；可通过各子目录的 package-lock.json 查找所用版本及其包内许可证。MIT 不授予第三方商标、服务或其他素材的权利。

## 本地验证记录

在 Windows、Node.js 24.15.0 上使用现有依赖副本验证（未验证全新 npm ci）：微信小程序与 H5 构建、React 后台构建、NestJS 构建、Prisma 客户端生成及新 SQLite 数据库建表。API 的健康检查、公开首页与默认禁用支付接口均返回 200；临时管理员能登录并访问后台统计接口。构建产物和验证数据不随源码分发。Vite 和 Webpack 有非阻塞的构建告警；正式部署前请升级和审查第三方依赖（包括项目当前使用的 Multer 1.x）。
