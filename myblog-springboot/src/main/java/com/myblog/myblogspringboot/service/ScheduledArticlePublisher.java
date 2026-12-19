package com.myblog.myblogspringboot.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 文章定时发布任务（对标 Express services/scheduledPublisher.js）。
 *
 * <p>周期性把「status=scheduled 且 scheduled_at &lt;= NOW()」的文章置为 published：
 * 首次执行在启动后立即发生（覆盖服务停机期间错过的时间点），之后按固定间隔轮询。
 * 间隔可用 {@code app.scheduled-publish-interval-ms} 覆盖（默认 15000ms）。
 *
 * <p>{@code @Profile("!tool")}：运维工具 profile 不启动定时任务
 * （tool 模式通常用于审计 / 体检，不应顺带改数据）。
 */
@Component
@Profile("!tool")
public class ScheduledArticlePublisher {

    private static final Logger log = LoggerFactory.getLogger(ScheduledArticlePublisher.class);

    private final ArticleService articleService;

    public ScheduledArticlePublisher(ArticleService articleService) {
        this.articleService = articleService;
    }

    @Scheduled(fixedDelayString = "${app.scheduled-publish-interval-ms:15000}")
    public void publishDueArticles() {
        try {
            int published = articleService.promoteScheduledArticles();
            if (published > 0) {
                log.info("[scheduled-publish] 已自动发布 {} 篇定时文章", published);
            }
        } catch (Exception e) {
            log.error("[scheduled-publish] 执行失败", e);
        }
    }
}
