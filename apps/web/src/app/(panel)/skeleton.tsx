import { Bone, CardBone, KpiBone, PageLoading, TitleBone } from "@/components/page-loading";

// Dashboard: greeting, the brief cards, then the shortcut chips and KPI tiles (components/briefs).
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-6">
      <TitleBone subtitle />
      <div className="grid gap-4 lg:grid-cols-12">
        <CardBone lines={3} className="min-h-40 lg:col-span-6" />
        <CardBone lines={3} className="min-h-40 lg:col-span-6" />
        <CardBone lines={2} className="lg:col-span-4" />
        <CardBone lines={2} className="lg:col-span-4" />
        <CardBone lines={2} className="lg:col-span-4" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Bone className="h-10 w-32 rounded-lg" />
        <Bone className="h-10 w-28 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        <KpiBone />
        <KpiBone />
        <KpiBone />
        <KpiBone />
      </div>
    </PageLoading>
  );
}
