export default function AdminGuruCommandCentreLoading() {
  return (
    <section className="space-y-4 rounded-[24px] border border-[#e8dcc8] bg-white p-4 sm:p-6">
      <div className="h-8 w-80 animate-pulse rounded-md bg-slate-200" />
      <div className="h-10 w-full max-w-2xl animate-pulse rounded-xl bg-slate-100" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_minmax(0,20rem)]">
        <div className="h-96 animate-pulse rounded-2xl border border-[#e8dcc8] bg-slate-100" />
        <div className="h-96 animate-pulse rounded-2xl border border-[#e8dcc8] bg-slate-100" />
        <div className="h-96 animate-pulse rounded-2xl border border-[#e8dcc8] bg-slate-100" />
      </div>
    </section>
  );
}
