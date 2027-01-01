export default function AdminIntegrationsLoading() {
  return (
    <section className="space-y-4 rounded-[24px] border border-[#e8dcc8] bg-white p-4 sm:p-6">
      <div className="h-8 w-48 animate-pulse rounded-md bg-[#f4efe4]" />
      <div className="h-10 w-full animate-pulse rounded-xl bg-[#f4efe4]" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="h-[220px] animate-pulse rounded-2xl border border-[#e8dcc8] bg-[#f4efe4]" />
        ))}
      </div>
    </section>
  );
}
