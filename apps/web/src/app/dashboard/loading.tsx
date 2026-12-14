export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-[#F3ECE0] px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="h-14 animate-pulse rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE]" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="h-20 animate-pulse rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE]" />
          <div className="h-20 animate-pulse rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE]" />
          <div className="h-20 animate-pulse rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE]" />
          <div className="h-20 animate-pulse rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE]" />
        </div>
        <div className="h-64 animate-pulse rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE]" />
      </div>
    </div>
  );
}
