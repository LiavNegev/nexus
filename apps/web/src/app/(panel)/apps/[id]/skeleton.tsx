import { Bone, CardBone, PageLoading } from "@/components/page-loading";

// One app: icon, name and install button, then its description and settings.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <Bone className="size-16 shrink-0 rounded-xl" />
        <div className="flex flex-1 flex-col gap-2">
          <Bone className="h-7 w-48" />
          <Bone className="h-4 w-64 max-w-full" />
        </div>
        <Bone className="h-10 w-28 rounded-lg" />
      </div>
      <CardBone lines={5} />
      <CardBone lines={3} />
    </PageLoading>
  );
}
