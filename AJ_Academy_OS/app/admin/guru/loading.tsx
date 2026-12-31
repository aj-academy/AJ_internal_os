export default function AdminGuruLoading() {
  return (
    <section className="space-y-4 rounded-[24px] border border-[#e8dcc8] bg-white p-4 sm:p-6">
      <div className="h-8 w-72 animate-pulse rounded-md bg-slate-200" />
      <div className="h-10 w-full max-w-xl animate-pulse rounded-xl bg-slate-100" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <div className="h-80 animate-pulse rounded-2xl border border-[#e8dcc8] bg-slate-100" />
        <div className="h-80 animate-pulse rounded-2xl border border-[#e8dcc8] bg-slate-100" />
      </div>
    </section>
  );
}
