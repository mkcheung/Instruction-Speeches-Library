/** The full-viewport "Loading…" placeholder shown while a route's or the
 * auth shell's initial query is in flight. */
export function FullPageSpinner() {
  return (
    <div className="flex min-h-svh items-center justify-center text-sm text-muted-foreground">
      Loading…
    </div>
  )
}
