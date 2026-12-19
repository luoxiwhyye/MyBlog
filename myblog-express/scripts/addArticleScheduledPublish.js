/**
 * 文章定时发布迁移脚本
 *
 * 用途（幂等，可重复执行）：
 *   1. article.status 枚举增加 'scheduled'（草稿 / 已发布 / 定时发布）
 *   2. 新增 article.scheduled_at  datetime NULL —— 定时发布时间（status=scheduled 时生效）
 *   3. 新增索引 idx_article_status_scheduled (status, scheduled_at) 供定时发布任务查询
 *
 * 运行方式：
 *   node scripts/addArticleScheduledPublish.js
 *   DRY_RUN=1 node scripts/addArticleScheduledPublish.js   # 只打印将要执行的语句，不写库
 *
 * ⚠️ 部署次序：先跑本脚本再加新代码 —— 列/枚举没到位前，新代码的 SQL 会报
 *    Unknown column 'scheduled_at' / Data truncated for column 'status'。
 *
 * ⚠️ 两件事必须同时做，否则会出现「列加了但应用不认」：
 *   1. 两份 myblog-1.1.sql（express / springboot）的建表语句都已同步；
 *   2. Express 与 Spring 的实体 / DTO / formatter / 更新白名单 / 定时任务都已接入。
 */

const pool = require("../config/database");

const DRY_RUN = ["1", "true", "yes"].includes(
  String(process.env.DRY_RUN || "").toLowerCase(),
);

const TARGET_STATUS_ENUM =
  "enum('draft','published','scheduled') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft'";
const COLUMN_DDL =
  "`scheduled_at` datetime NULL DEFAULT NULL COMMENT '定时发布时间（status=scheduled 时生效）'";
const INDEX_NAME = "idx_article_status_scheduled";
const INDEX_DDL = `ADD INDEX \`${INDEX_NAME}\`(\`status\` ASC, \`scheduled_at\` ASC)`;

const getColumnType = async (conn, table, column) => {
  const [rows] = await conn.query(
    `SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return rows.length > 0 ? String(rows[0].type || "") : "";
};

const columnExists = async (conn, table, column) => {
  const type = await getColumnType(conn, table, column);
  return type !== "";
};

const indexExists = async (conn, table, indexName) => {
  const [rows] = await conn.query(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [table, indexName],
  );
  return rows.length > 0;
};

const runAlter = async (conn, label, stmt) => {
  if (DRY_RUN) {
    console.log(`[addArticleScheduledPublish] 将执行（${label}）：\n${stmt};`);
    return;
  }
  console.log(`[addArticleScheduledPublish] 执行 ${label} ...`);
  await conn.query(stmt);
};

const up = async () => {
  const conn = await pool.getConnection();
  try {
    console.log(
      `[addArticleScheduledPublish] 开始（${DRY_RUN ? "DRY_RUN：只打印不执行" : "实际执行"}）`,
    );

    // 1) status 枚举增加 scheduled
    const statusType = await getColumnType(conn, "article", "status");
    if (!statusType.includes("'scheduled'")) {
      await runAlter(
        conn,
        "article.status 枚举增加 scheduled",
        `ALTER TABLE \`article\` MODIFY COLUMN \`status\` ${TARGET_STATUS_ENUM} COMMENT '发布状态'`,
      );
    } else {
      console.log(
        "[addArticleScheduledPublish] article.status 已包含 scheduled，跳过",
      );
    }

    // 2) 新增 scheduled_at 列
    if (await columnExists(conn, "article", "scheduled_at")) {
      console.log(
        "[addArticleScheduledPublish] article.scheduled_at 已存在，跳过",
      );
    } else {
      await runAlter(
        conn,
        "新增 article.scheduled_at",
        `ALTER TABLE \`article\` ADD COLUMN ${COLUMN_DDL}`,
      );
    }

    // 3) 新增 (status, scheduled_at) 索引
    if (await indexExists(conn, "article", INDEX_NAME)) {
      console.log(`[addArticleScheduledPublish] 索引 ${INDEX_NAME} 已存在，跳过`);
    } else {
      await runAlter(
        conn,
        `新增索引 ${INDEX_NAME}`,
        `ALTER TABLE \`article\` ${INDEX_DDL}`,
      );
    }

    // 复核
    if (!DRY_RUN) {
      const [[row]] = await conn.query(
        "SELECT COUNT(*) AS count FROM `article` WHERE status = 'scheduled'",
      );
      console.log(
        `[addArticleScheduledPublish] 当前定时发布文章：${row.count} 篇`,
      );
    }
    console.log(
      `[addArticleScheduledPublish] 完成${DRY_RUN ? "（DRY_RUN，未写入任何改动）" : ""}`,
    );
  } finally {
    conn.release();
    await pool.end();
  }
};

up().catch((err) => {
  console.error("[addArticleScheduledPublish] 迁移失败：", err);
  process.exit(1);
});
