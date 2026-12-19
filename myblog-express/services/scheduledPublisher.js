/**
 * 文章定时发布任务
 *
 * 周期性把「status=scheduled 且 scheduled_at <= NOW()」的文章置为 published：
 *   - 首次启动立即执行一次（覆盖服务停机期间错过的时间点）；
 *   - 之后每 15s 轮询一次（可用 SCHEDULED_PUBLISH_INTERVAL_MS 覆盖）；
 *   - 条件更新 + 逐条同步 Meilisearch + 失效 labels / types 缓存；
 *   - 定时器 unref()，不阻止进程退出；同一时刻只允许一个实例在跑（防重入）。
 *
 * 与 Spring 侧 ScheduledArticlePublisher 同口径；两端都部署时更新幂等、不会重复发布。
 */

const articleModel = require("../models/Article");
const meilisearch = require("./meilisearch");
const cache = require("../middleware/cache");

const DEFAULT_INTERVAL_MS = 15000;

let timer = null;
let running = false;

const publishDueArticles = async () => {
  if (running) return 0;
  running = true;
  try {
    const ids = await articleModel.getDueScheduledArticleIds();
    let published = 0;

    for (const id of ids) {
      const affected = await articleModel.publishScheduledArticle(id);
      if (!affected) continue;
      published += 1;

      const article = await articleModel.getArticleById(id);
      if (article && article.status === "published") {
        await meilisearch.syncArticle(article);
      }
    }

    if (published > 0) {
      await cache.invalidate("labels");
      await cache.invalidate("types");
      console.log(`[scheduled-publish] 已自动发布 ${published} 篇定时文章`);
    }
    return published;
  } catch (err) {
    console.error("[scheduled-publish] 执行失败:", err.message);
    return 0;
  } finally {
    running = false;
  }
};

const start = (intervalMs = Number(process.env.SCHEDULED_PUBLISH_INTERVAL_MS) || DEFAULT_INTERVAL_MS) => {
  if (timer) return timer;
  // 启动即补跑一次（catch-up）
  void publishDueArticles();
  timer = setInterval(() => {
    void publishDueArticles();
  }, Math.max(1000, intervalMs));
  // 不阻止进程退出（优雅关闭 / 测试环境）
  timer.unref?.();
  return timer;
};

const stop = () => {
  if (timer) clearInterval(timer);
  timer = null;
};

module.exports = { publishDueArticles, start, stop };
