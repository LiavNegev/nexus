import { Bone, PageLoading } from "@/components/page-loading";

// Sign-in, sign-up, setup and invite pages: the brand stays (layout), the form card loads.
export default function Skeleton() {
  return (
    <PageLoading>
      <div className="card flex flex-col gap-4 p-5">
        <Bone className="h-4 w-20" />
        <Bone className="h-10 w-full rounded-lg" />
        <Bone className="h-4 w-20" />
        <Bone className="h-10 w-full rounded-lg" />
        <Bone className="mt-2 h-10 w-full rounded-lg" />
      </div>
    </PageLoading>
  );
}
