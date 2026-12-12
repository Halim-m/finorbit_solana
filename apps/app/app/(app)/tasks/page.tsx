"use client";

import { useSession, useTasks } from "@finscope/app-core";
import type { TaskView } from "@finscope/contracts";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Busy } from "@/components/Busy";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/Shell";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";
import type { Key } from "@/lib/t";

const STATUS: Record<TaskView["status"], [string, Key]> = { available: ["", "taskAvailable"], holding: ["b", "taskHolding"], completed: ["g", "taskCompleted"], broken: ["r", "taskBroken"] };

function Card({ task }: { task: TaskView }) {
  const { t, lang } = useApp();
  const { client } = useSession();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tone, key] = STATUS[task.status];
  const act = async (what: "start" | "check") => {
    setBusy(true);
    setError(null);
    try { await client.request("POST", `/campaigns/${task.campaignId}/tasks/${task.id}/${what}`); await qc.invalidateQueries({ queryKey: ["tasks"] }); } catch (e) { setError(t(errorKey(e))); } finally { setBusy(false); }
  };
  const pct = Math.round((task.daysHeld / task.holdDays) * 100);
  const date = (iso: string) => new Date(iso).toLocaleString(lang === "tr" ? "tr-TR" : "en-US", { dateStyle: "medium", timeStyle: "short" });
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14, background: task.status === "completed" ? "var(--green-soft)" : task.status === "broken" ? "var(--red-soft)" : undefined }}>
      <div className="row between"><div><b style={{ fontSize: 18 }}>{task.title[lang]}</b><div className="lbl">{task.campaignTitle[lang]}</div></div><span className={`tag ${tone}`}>{t(key)}</span></div>
      <p className="muted" style={{ fontSize: 14 }}>{task.body[lang]}</p>
      <div className="row between"><div><div className="lbl">{t("taskBonus")}</div><div className="prize" style={{ fontSize: 36 }}>${task.bonus}</div></div><div style={{ textAlign: "right" }}><div className="lbl">{t("taskNeed")}</div><b className="mono">{task.minAmount} · {task.holdDays} {t("taskDays")}</b></div></div>
      {task.status !== "available" && (
        <div>
          <div className="row" style={{ gap: 10 }}><div className="progress" style={{ flex: 1, height: 12 }}><span style={{ width: `${pct}%` }} /></div><span className="lbl">{task.daysHeld} / {task.holdDays} {t("taskDays")}</span></div>
          {task.lastCheckedAt && <div className="lbl" style={{ marginTop: 6 }}>{t("taskLastChecked")}: {date(task.lastCheckedAt)}</div>}
        </div>
      )}
      {task.status === "completed" && <div className="notice ok"><span style={{ fontSize: 14 }}><b>{task.paid ? t("taskPaid") : t("taskPayPending")}</b></span></div>}
      {error && <div className="err" role="alert">{error}</div>}
      {task.status === "available" && <button className="btn y lg" disabled={busy} onClick={() => act("start")}>{t("taskStart")}</button>}
      {task.status === "holding" && <button className="btn" disabled={busy} onClick={() => act("check")}>{t("taskCheck")}</button>}
      <p className="muted" style={{ fontSize: 12 }}>{t("taskNote")}</p>
    </section>
  );
}

export default function TasksPage() {
  const { t } = useApp();
  const q = useTasks();
  return (
    <Shell>
      <main className="wrap" style={{ maxWidth: 760, display: "flex", flexDirection: "column", gap: 16 }}>
        <Link className="row" href="/campaigns/" style={{ fontWeight: 900 }}><Icon name="back" />{t("campaigns")}</Link>
        <div><h1>{t("tasks")}</h1><p className="muted" style={{ marginTop: 6 }}>{t("taskIntro")}</p></div>
        {q.isLoading && <Busy />}
        {q.data && q.data.tasks.length === 0 && <div className="empty"><h3>{t("noTasks")}</h3><p className="muted" style={{ maxWidth: 340 }}>{t("noTasksBody")}</p></div>}
        {q.data?.tasks.map((x) => <Card key={x.id} task={x} />)}
      </main>
    </Shell>
  );
}
