import type { Receipt } from "@/lib/domain";
import { ArtifactActions } from "./artifact-actions";
import { Butterfly } from "./butterfly";

/** A paper slip, printed only after every check has passed. */
export function ReceiptCard({ receipt }: { receipt: Receipt }) {
  return (
    <article className="sheet receipt unfold px-6 pb-9 pt-7 sm:px-9">
      <div className="flex items-start justify-between gap-4">
        <div className="pt-1">
          <p className="font-semibold text-[#2458bd]">Action receipt</p>
          <p className="text-sm tabular-nums text-[#4a567a]">
            <time dateTime={receipt.completedAt}>{new Date(receipt.completedAt).toLocaleString()}</time>
          </p>
          {receipt.mode === "demo" && <p className="text-sm font-semibold text-[#8a5200]">Demo data</p>}
        </div>
        <span className="-mr-3 -mt-3 rounded-2xl bg-night p-2.5">
          <Butterfly hash={receipt.evidence.sha256} alive className="w-24 sm:w-32" />
        </span>
      </div>
      <h2 className="mt-3 text-2xl font-bold leading-tight sm:text-4xl">{receipt.action}</h2>
      <p className="mt-3 text-lg">{receipt.result}</p>

      <ul aria-label="Checked after execution" className="mt-6 space-y-1.5 border-y border-dashed border-[#0d1530]/25 py-5">
        {receipt.evidence.checks.map((check, index) => (
          <li key={check.label} className="arrive flex gap-3" style={{ animationDelay: `${300 + index * 160}ms`, animationFillMode: "backwards" }}>
            <svg viewBox="0 0 16 16" className="mt-1.5 size-4 shrink-0 text-[#1f66e0]" aria-hidden="true">
              <path d="M2 8.5 6 12.5 14 3.5" fill="none" stroke="currentColor" strokeWidth="2.6" />
            </svg>
            {check.label}
          </li>
        ))}
      </ul>

      <dl className="mt-5 space-y-3">
        <div>
          <dt className="text-sm text-[#4a567a]">You said</dt>
          <dd>“{receipt.intention}”</dd>
        </div>
        {receipt.approval.method === "voice" && (
          <div>
            <dt className="text-sm text-[#4a567a]">You approved by voice</dt>
            <dd>
              “{receipt.approval.words}”
              {receipt.approval.english && <span className="block">In English: “{receipt.approval.english}”</span>}
              <span className="block text-sm text-[#4a567a]">
                Sarvam Prism: {Math.floor(receipt.approval.probability * 100)}% sure it was a yes
              </span>
            </dd>
          </div>
        )}
        {receipt.followUp && (
          <div>
            <dt className="text-sm text-[#4a567a]">Afterwards</dt>
            <dd>{receipt.followUp.answer === "happened" ? "You said it happened." : "It did not happen, so you moved it."}</dd>
          </div>
        )}
        <div>
          <dt className="text-sm text-[#4a567a]">Fingerprint of the result</dt>
          <dd>
            <code title={receipt.evidence.sha256} className="text-sm">
              {receipt.evidence.sha256.slice(0, 16)}
            </code>
            <span className="ml-2 text-sm text-[#4a567a]">Your butterfly is drawn from it.</span>
          </dd>
        </div>
      </dl>
      <div className="mt-7">
        <ArtifactActions receipt={receipt} />
      </div>
    </article>
  );
}
