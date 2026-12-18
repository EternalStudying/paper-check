-- 在专用的持久化 Turso 数据库中执行一次。重复执行不会清空历史。
CREATE TABLE IF NOT EXISTS paper_budget (
  id TEXT PRIMARY KEY NOT NULL,
  micros INTEGER NOT NULL CHECK (typeof(micros)='integer' AND micros > 0),
  pending INTEGER NOT NULL CHECK (pending IN (0,1))
);

-- 包括等待结算或无法核实的预留。只读查询，不会重置额度。
SELECT COALESCE(SUM(micros),0)/1000000.0 AS used_or_reserved_cny,
       (5000000-COALESCE(SUM(micros),0))/1000000.0 AS remaining_cny,
       COALESCE(SUM(pending),0) AS unsettled
FROM paper_budget;
