/** The state of the quiz answers on the server, for the classic card and the eye: on their way, saved, or not saved. */
export function SaveStatus({ status, onRetry, className = 'meta' }) {
  return (
    <span className={`${className} save-status ${status}`} role="status">
      {status === 'saving' && 'Saving…'}
      {status === 'saved' && 'All answers saved'}
      {status === 'idle' && 'Answers are saved as you go'}
      {status === 'error' && (
        <>
          An answer is not saved{' '}
          <button type="button" className="linkbtn" onClick={onRetry}>
            Retry
          </button>
        </>
      )}
    </span>
  );
}
