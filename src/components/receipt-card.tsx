import type { Receipt } from "@/lib/domain";
import { ArtifactActions } from "./artifact-actions";
import { Butterfly } from "./butterfly";

export function ReceiptCard({ receipt }: { receipt: Receipt }) {
  return (
    <article className="panel arrive relative overflow-hidden">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-semibold text-morpho">Action receipt</p>
          {receipt.mode === "demo" && <p className="text-sm text-pollen">Demo data</p>}
        </div>
        <Butterfly open={1} hash={receipt.evidence.sha256} alive className="-mr-2 -mt-2 w-28 sm:w-36" />
      </div>
      <h2 className="mt-1 text-2xl font-semibold leading-tight sm:text-3xl">{receipt.action}</h2>
      <p className="mt-3 text-lg">{receipt.result}</p>

      <dl className="mt-6 space-y-5 border-t border-dashed border-line pt-5">
        <div>
          <dt className="text-sm text-mist">You said</dt>
          <dd className="mt-1">“{receipt.intention}”</dd>
        </div>
        {receipt.approval.method === "voice" && (
          <div>
            <dt className="text-sm text-mist">You approved by voice</dt>
            <dd className="mt-1">
              “{receipt.approval.words}”
              <span className="ml-2 text-sm text-mist">
                Sarvam Prism: {Math.floor(receipt.approval.probability * 100)}% sure it was a yes
              </span>
            </dd>
          </div>
        )}
        <div>
          <dt className="text-sm text-mist">Checked after execution</dt>
          <dd>
            <ul className="mt-1 space-y-1">
              {receipt.evidence.checks.map((check) => (
                <li key={check.label} className="flex gap-2.5">
                  <svg viewBox="0 0 16 16" className="mt-1.5 size-3.5 shrink-0 text-morpho" aria-hidden="true">
                    <path d="M2 8.5 6 12.5 14 3.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
                  </svg>
                  {check.label}
                </li>
              ))}
            </ul>
          </dd>
        </div>
        <div>
          <dt className="text-sm text-mist">Fingerprint</dt>
          <dd className="mt-1 text-sm text-mist">
            <code title={receipt.evidence.sha256}>{receipt.evidence.sha256.slice(0, 16)}</code>
            <span className="ml-2">The butterfly above is drawn from it.</span>
          </dd>
        </div>
      </dl>
      <div className="mt-6 empty:hidden">
        <ArtifactActions tool={receipt.tool} artifactId={receipt.evidence.artifactId} />
      </div>
      <p className="mt-4 text-sm tabular-nums text-mist">
        <time dateTime={receipt.completedAt}>{new Date(receipt.completedAt).toLocaleString()}</time>
      </p>
    </article>
  );
}
