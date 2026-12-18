import { LoadingPapers } from "@/components/LoadingPapers";

export default function Loading() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-14">
      <div className="w-full max-w-[25rem]">
        <LoadingPapers />
      </div>
    </main>
  );
}
