/** One line that says what failed, and a way to try again. */
import { Btn } from "../motion/kit";

export function ErrorLine({ error, retry }: { error?: Error | string; retry?: () => void }) {
  if (!error) return null;
  const msg = typeof error === "string" ? error : error.message;
  return (
    <div className="error-line" role="alert">
      <span>{msg}</span>
      {retry && (
        <Btn type="button" className="btn btn-ghost btn-sm" onClick={retry}>
          Retry
        </Btn>
      )}
    </div>
  );
}
