import { useLingui } from "@lingui/react/macro";
import type { BillingStatus, DemoQuoteInput } from "@rakazo/contracts";
import { prepaidContinuationAvailable } from "@rakazo/contracts";
import { isBillingUnavailable } from "@rakazo/i18n/user-error";
import { useLocalSearchParams } from "expo-router";
import type { ComponentRef } from "react";
import { useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, TextInput, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { openBillingPage } from "../../lib/billing/billing";
import { useMobileTokens } from "../../lib/native/native";
import { accountRpcQuery, rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { NativeActionButton } from "../native/native-action-button";
import { NativeSegmentedControl } from "../native/native-segmented-control";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";
import { ContinuePrepaid } from "./continue-prepaid";

export function PrepaidPlans({ status }: { status: BillingStatus }) {
  const { t } = useLingui();
  const billing = useScreenQuery(accountRpcQuery("me"));
  const billingDisabled = billing.data?.billingEnabled === false;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const plansY = useRef(0);
  const params = useLocalSearchParams<{ plan?: string; interval?: string }>();
  const [plan, setPlan] = useState<DemoQuoteInput["plan"]>(
    (params.plan ??
      (status.state === "active" && status.byokTier === "pro" ? "team" : "starter")) === "team"
      ? "team"
      : "starter",
  );
  const [interval, setInterval] = useState<DemoQuoteInput["interval"]>(
    (params.interval ?? (status.state === "active" ? status.byokInterval : "month")) === "year"
      ? "year"
      : "month",
  );
  const [draft, setDraft] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const benefits = useScreenQuery(rpcQuery("billing/benefits"), { enabled: !billingDisabled });
  const coupon = benefits.data?.demoCoupon;
  const canPay = !billingDisabled && Boolean(status.canPay ?? status.canManage);
  const quote = useScreenQuery(
    rpcQuery("billing/demoQuote", { plan, interval, coupon: submitted ?? "" }),
    { enabled: canPay && Boolean(coupon && submitted) },
  );
  const result = coupon && submitted && canPay && !quote.isError ? quote.data : undefined;
  const tier = plan === "team" ? "pro" : "standard";
  const offer = status.byokTiers?.find((item) => item.tier === tier);
  const amount = interval === "year" ? offer?.annualPriceCents : offer?.monthlyPriceCents;
  const money = (n: number) => `${n.toLocaleString("vi-VN")} đ`;
  const checkout = useSave<void>({
    stale: [rpcQuery("billing/status").queryKey],
    save: async (_, send) => {
      const { url } = await send("billing/checkout", { client: "mobile", tier, interval });
      await openBillingPage(url, send);
    },
    onFailed: (error) => {
      if (!isBillingUnavailable(error)) Alert.alert(t`Could not open billing`);
    },
  });
  const tokens = useMobileTokens();
  if (billingDisabled || [benefits.error, quote.error, checkout.error].some(isBillingUnavailable)) {
    return <SettingsRow title={t`Coming soon`} />;
  }
  return (
    <ScrollView ref={scroll} contentInsetAdjustmentBehavior="automatic">
      {prepaidContinuationAvailable(status) && (
        <ContinuePrepaid
          status={status}
          onPlans={() => scroll.current?.scrollTo({ y: plansY.current })}
        />
      )}
      <View
        onLayout={(event) => {
          plansY.current = event.nativeEvent.layout.y;
        }}
      >
        <NativeSegmentedControl
          accessibilityLabel="Gói"
          options={[
            { value: "starter", label: "Gói Starter" },
            { value: "team", label: "Gói Team" },
          ]}
          value={plan}
          onChange={setPlan}
        />
      </View>
      <NativeSegmentedControl
        accessibilityLabel="Kỳ thanh toán"
        options={[
          { value: "month", label: "Tháng" },
          { value: "year", label: "Năm" },
        ]}
        value={interval}
        onChange={setInterval}
      />
      {benefits.isError ? (
        <SettingsRow title="Thử tải lại bảng giá" onPress={() => void benefits.refetch()} />
      ) : !benefits.data ? (
        <ActivityIndicator />
      ) : coupon ? (
        <SettingsGroup label={benefits.data.demoPercent ? "Ưu đãi ra mắt (mẫu)" : "Gia hạn (mẫu)"}>
          {Boolean(benefits.data.demoPercent) && (
            <SettingsRow title="Giảm kỳ đầu" value={`${benefits.data.demoPercent}%`} />
          )}
          <TextInput
            style={{ color: tokens.foreground }}
            accessibilityLabel="Mã ưu đãi"
            value={draft ?? coupon}
            maxLength={32}
            onChangeText={(v) => {
              setDraft(v);
              setSubmitted(null);
            }}
          />
          <NativeActionButton
            label="Xem đơn mẫu"
            disabled={!canPay || !(draft ?? coupon).trim()}
            onPress={() =>
              submitted === (draft ?? coupon).trim()
                ? void quote.refetch()
                : setSubmitted((draft ?? coupon).trim())
            }
          />
          {submitted && quote.isError && (
            <SettingsRow title="Không xem được đơn mẫu. Kiểm tra mã ưu đãi." />
          )}
          {result && <SettingsRow title="Giá gốc kỳ này" value={money(result.originalVnd)} />}
          {result && <SettingsRow title="Giảm lần đầu" value={money(result.discountVnd)} />}
          {Boolean(result?.protectedSavingsVnd) && (
            <SettingsRow title="Giảm nhờ giữ giá" value={money(result?.protectedSavingsVnd ?? 0)} />
          )}
          {Boolean(result?.creditVnd) && (
            <SettingsRow title="Trừ giá trị gói còn lại" value={money(result?.creditVnd ?? 0)} />
          )}
          {result?.gifts.map((g) => (
            <SettingsRow key={g} title={g} detail="Quà mẫu" value="0 đ" />
          ))}
          {result && <SettingsRow title="Tổng mẫu" value={money(result.totalVnd)} />}
          {result && (
            <SettingsRow
              title="Gia hạn"
              value={money(result.renewalVnd) + (interval === "year" ? " / năm" : " / tháng")}
            />
          )}
          {result && (
            <SettingsRow
              title="QR mẫu, không chuyển tiền"
              trailing={
                <Svg
                  width={128}
                  height={128}
                  viewBox={[-4, -4, result.qr.size + 8, result.qr.size + 8].join(" ")}
                >
                  <Rect
                    x={-4}
                    y={-4}
                    width={result.qr.size + 8}
                    height={result.qr.size + 8}
                    fill="white"
                  />
                  <Path d={result.qr.path} fill="black" />
                </Svg>
              }
            />
          )}
          {result && (
            <OpenDemoOrder
              key={JSON.stringify([plan, interval, result.coupon, result.totalVnd])}
              input={{ plan, interval, coupon: result.coupon }}
              total={result.totalVnd}
            />
          )}
        </SettingsGroup>
      ) : (
        <SettingsGroup>
          <SettingsRow
            title={offer?.name ?? plan}
            value={amount == null ? undefined : money(amount)}
          />
          <NativeActionButton
            label="Thanh toán bằng QR"
            disabled={!canPay || amount == null}
            busy={checkout.pending}
            onPress={() => checkout.run()}
          />
        </SettingsGroup>
      )}
    </ScrollView>
  );
}

function OpenDemoOrder({ input, total }: { input: DemoQuoteInput; total: number }) {
  const [code, setCode] = useState("");
  const save = useSave({
    save: (_: undefined, send) =>
      send("billing/createDemoOrder", { ...input, expectedTotalVnd: total }),
    onSaved: (result) => setCode(result.code),
    onFailed: () => Alert.alert("Không tạo được đơn mẫu. Hãy xem lại giá."),
  });
  return code ? (
    <SettingsRow title="Mã đơn mô phỏng" value={code} />
  ) : (
    <NativeActionButton
      label="Tạo đơn mô phỏng"
      disabled={save.pending}
      onPress={() => save.run(undefined)}
    />
  );
}
