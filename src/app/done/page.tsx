"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Butterfly } from "@/components/butterfly";
import { ReceiptCard } from "@/components/receipt-card";
import { api, messageOf, type AppState } from "@/lib/client";

export default function DonePage() {
  const [state, setState] = useState<AppState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    api
      .state()
      .then((loaded) => {
        if (!current) return;
        setState(loaded);
        if (loaded.problem) setError(loaded.problem);
      })
      .catch((cause: unknown) => current && setError(messageOf(cause)));
    return () => {
      current = false;
    };
  }, []);

  const markTask = (id: string, done: boolean) =>
    setState(
      (previous) =>
        previous && {
          ...previous,
          tasks: previous.tasks.map((task) => (task.id === id ? { ...task, done } : task)),
        },
    );

  const toggle = async (id: string, done: boolean) => {
    setError("");
    markTask(id, done);
    try {
      await api.setTaskDone(id, done);
    } catch (cause) {
      markTask(id, !done);
      setError(messageOf(cause));
    }
  };

  const erase = async () => {
    setError("");
    try {
      await api.erase();
      sessionStorage.removeItem("papillon.run");
      setState((previous) => previous && { ...previous, receipts: [], tasks: [] });
      setConfirming(false);
      setSelected(null);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const receipt = state?.receipts.find((candidate) => candidate.id === selected);
  const empty = state !== null && state.receipts.length === 0 && state.tasks.length === 0;

  return (
    <main className="mx-auto max-w-5xl px-5 pb-24 pt-4">
      <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">Finished</h1>
      {error && (
        <p role="alert" className="mt-5 text-alarm">
          {error}
        </p>
      )}
      {!state && !error && (
        <p role="status" className="mt-6 text-mist">
          Loading
        </p>
      )}
      {empty && (
        <div className="mt-8">
          <p className="text-lg text-mist">Each action you finish becomes a butterfly here.</p>
          <Link href="/" className="button-approve mt-6">
            Make your first move
          </Link>
        </div>
      )}

      {state && state.receipts.length > 0 && (
        <>
          <p className="mt-3 text-lg text-mist">
            One butterfly for each verified action, drawn from the fingerprint of its result.
          </p>
          <ul className="mt-10 grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 lg:grid-cols-4">
            {state.receipts.map((item, index) => (
              <li key={item.id} className={index % 2 === 1 ? "translate-y-8" : undefined}>
                <button
                  type="button"
                  aria-pressed={item.id === selected}
                  onClick={() => setSelected(item.id === selected ? null : item.id)}
                  className="group w-full rounded-3xl p-2 text-center aria-pressed:bg-dusk"
                >
                  <span
                    className="block transition-transform duration-500 group-hover:scale-110"
                    style={{ filter: "drop-shadow(0 0 28px #2f7dff55)" }}
                  >
                    <span
                      className="block"
                      style={{ animation: `hover ${5 + (index % 3)}s ease-in-out ${-index * 1.7}s infinite` }}
                    >
                      <Butterfly hash={item.evidence.sha256} alive className="w-full" />
                    </span>
                  </span>
                  <span className="mt-2 block leading-snug">{item.action}</span>
                  <span className="mt-1 block text-sm text-mist">
                    {new Date(item.completedAt).toLocaleDateString()}
                    {item.mode === "demo" && <span className="text-pollen"> Demo data</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {receipt && (
        <div
          key={receipt.id}
          ref={(element) => element?.scrollIntoView({ behavior: "smooth", block: "start" })}
          className="mx-auto max-w-2xl scroll-mt-4 pt-16"
        >
          <ReceiptCard key={receipt.id} receipt={receipt} />
        </div>
      )}

      {state && state.tasks.length > 0 && (
        <section aria-labelledby="tasks" className="mt-14 max-w-2xl">
          <h2 id="tasks" className="text-2xl font-semibold">
            Saved tasks
          </h2>
          <ul className="mt-4 divide-y divide-line">
            {state.tasks.map((task) => (
              <li key={task.id}>
                <label className="flex cursor-pointer gap-4 py-4">
                  <input
                    type="checkbox"
                    checked={task.done}
                    onChange={(event) => void toggle(task.id, event.target.checked)}
                    className="mt-0.5 size-6 shrink-0 accent-morpho"
                  />
                  <span className={task.done ? "text-mist line-through" : ""}>
                    {task.title}
                    {task.notes && <span className="block text-sm text-mist">{task.notes}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}

      {state && !empty && (
        <div className="mt-14 border-t border-line pt-6">
          {confirming ? (
            <div className="flex flex-wrap items-center gap-3">
              <p>Erase every receipt, file and task from this browser’s session?</p>
              <button type="button" className="button-plain text-alarm" onClick={() => void erase()}>
                Erase everything
              </button>
              <button type="button" className="button-plain" onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="py-2 text-mist underline underline-offset-4"
              onClick={() => setConfirming(true)}
            >
              Erase my data
            </button>
          )}
        </div>
      )}
    </main>
  );
}
