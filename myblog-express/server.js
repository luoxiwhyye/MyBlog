const app = require("./app");
const pool = require("./config/database");
const { initBlogger } = require("./utils/initBlogger");
const { checkUploadsDir } = require("./utils/uploadSelfCheck");
const { assertSecret } = require("./config/jwt");
const { connectRedis, closeRedis } = require("./config/redis");
const scheduledPublisher = require("./services/scheduledPublisher");
require("dotenv").config();

const PORT = process.env.PORT || 3000;

let server;
let initError = null;

const startServer = async () => {
  try {
    // P0: JWT Secret 安全检查
    assertSecret();

    console.log("✅ 数据库连接成功");

    // 初始化 Redis（失败不阻塞启动）
    await connectRedis();

    await initBlogger();

    // 定时发布：启动即补跑一次 + 每 15s 轮询（定时器已 unref，不阻塞退出）
    scheduledPublisher.start();

    // uploads 目录自检：图片 404 最常见的成因就是「后端指向了另一份 uploads」，
    // 而它不报任何错。自检只打印，失败也不阻断启动。
    try {
      await checkUploadsDir();
    } catch (err) {
      console.warn("[uploads] 目录自检失败（忽略）:", err.message);
    }

    server = app.listen(PORT, () => {
      console.log(`✅ 服务器启动成功，端口: ${PORT}`);

      // 缓存预热：延迟 1.5s 等监听就绪后预取常用接口，缓解首次访问慢
      if (process.env.CACHE_PREHEAT !== "false") {
        setTimeout(() => {
          const cache = require("./middleware/cache");
          cache
            .preheat({
              prefixes: ["settings", "types", "labels"],
              ttl: 300,
            })
            .then(() => {
              console.log("[cache] 启动预热完成");
            });
        }, 1500);
      }
    });
  } catch (err) {
    initError = err;
    console.error("❌ 初始化失败:", err.message);
    // 开发环境继续启动方便调试；生产环境应中止
    if (process.env.NODE_ENV === "production") {
      console.error("❌ 生产环境初始化失败，服务不启动。");
      process.exit(1);
    }
    server = app.listen(PORT, () => {
      console.log(`⚠️ 服务器以降级模式启动（初始化失败），端口: ${PORT}`);
    });
  }
};

startServer();

// 优雅关闭
const gracefulShutdown = async () => {
  console.log("准备关闭服务器...");

  server.close(async () => {
    console.log("HTTP 服务器已关闭");

    try {
      // 关闭数据库连接池
      await pool.end();
      console.log("数据库连接已关闭");
      // 关闭 Redis 连接
      await closeRedis();
    } catch (err) {
      console.error("关闭连接时出错:", err);
    }

    process.exit(0);
  });

  // 30秒后强制退出
  setTimeout(() => {
    console.error("无法正常关闭，强制退出");
    process.exit(1);
  }, 30000);
};

// 监听关闭信号
process.on("SIGTERM", gracefulShutdown);
process.on("SIGINT", gracefulShutdown);

// 处理未捕获的异常
process.on("uncaughtException", (err) => {
  console.error("未捕获的异常:", err);
  process.exit(1);
});

// 处理未处理的 Promise 拒绝
process.on("unhandledRejection", (reason, promise) => {
  console.error("未处理的 Promise 拒绝:", reason);
  process.exit(1);
});

module.exports = server;
