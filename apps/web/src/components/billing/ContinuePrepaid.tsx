import type { BillingStatus } from "@rakazo/contracts";
import { PREPAID_BOT_EXPORT_DETAIL } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { downloadArtifactBytes } from "../../lib/pages/artifact-open";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { VNBOT_COMMUNITY_URL } from "../../lib/vnbot-links";

export function ContinuePrepaid({
  status,
  onPlans,
}: {
  status: BillingStatus;
  onPlans: () => void;
}) {
  const [exporting, setExporting] = useState(false);
  const queries = useSpaceQueries();
  const bots = useQuery({ ...queries.bots.list.queryOptions(), enabled: exporting });
  const save = useSave({
    save: (botId: string, rpc) => rpc.botShares.exportFile({ botId }),
    onSaved: (file) =>
      downloadArtifactBytes(
        "vnbot.bot.json",
        "application/json",
        new TextEncoder().encode(JSON.stringify(file)),
      ),
  });
  return (
    <section className="space-y-2">
      <h2 className="text-heading3">Cách tiếp tục</h2>
      {status.retentionEndsAt && status.state === "canceled" && (
        <p>Hạn giữ dữ liệu: {new Date(status.retentionEndsAt).toLocaleDateString("vi-VN")}.</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button onClick={onPlans}>Tiếp tục với VNBot Cloud</Button>
        <Button
          variant="outline"
          aria-expanded={exporting}
          onClick={() => setExporting(!exporting)}
        >
          Đưa bot về máy của bạn
        </Button>
        <Button
          variant="outline"
          nativeButton={false}
          render={<a href="https://vnbot.run/tu-van-hanh/" />}
        >
          Hướng dẫn tự vận hành
        </Button>
        <a className="underline" href={VNBOT_COMMUNITY_URL}>
          Vào cộng đồng AIKING
        </a>
      </div>
      {exporting && (
        <div className="space-y-2">
          <p>{PREPAID_BOT_EXPORT_DETAIL}</p>
          <p>
            Bạn có thể khôi phục phiên bản Mẫu bot đã sở hữu trong cùng Organization. Trước khi
            chuyển sang app trên máy của bạn hoặc Docker, hãy tải file bot và sao lưu riêng dữ liệu
            cần giữ.
          </p>
          {bots.isLoading && <p>Đang tải danh sách bot…</p>}
          {bots.isError && <p role="alert">Không tải được danh sách bot.</p>}
          {bots.data?.length === 0 && <p>Space này chưa có bot.</p>}
          {bots.data?.map((bot) => (
            <Button
              key={bot.id}
              variant="outline"
              disabled={save.pending}
              onClick={() => save.run(bot.id)}
            >
              Tải file bot <span className="text-muted-foreground">{bot.name}</span>
            </Button>
          ))}
          {save.error && <p role="alert">Không xuất được file bot.</p>}
        </div>
      )}
    </section>
  );
}
