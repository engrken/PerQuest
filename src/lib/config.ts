import { prisma } from "@/lib/prisma";

export type AppConfig = {
  currency: string; minimumWithdrawalCents: number; minimumStreakDays: number; minimumCompletedTasks: number;
  referralShareBps: number; referralBountyCents: number; welcomeBonusCents: number; welcomeBonusPercentBps: number; profileSetupRewardCents: number;
  rewardPacingWeights: { earlyBps: number; middleBps: number; finalBps: number };
  checkinRewardCents: number; dailySpinCapCents: number; promotionalDrawEnabled: boolean;
  promotionalDrawLegallyApproved: boolean; promotionalDrawApprovalReference: string; weeklyLeaderboardPoolCents: number;
  welcomeBonusEnabled: boolean; checkinScheduleCents: number[];
};

export const defaults: AppConfig = {
  currency: "PHP",
  minimumWithdrawalCents: 50_000,
  minimumStreakDays: 3,
  minimumCompletedTasks: 1,
  referralShareBps: 1_250,
  referralBountyCents: 2_500,
  welcomeBonusCents: 0,
  welcomeBonusPercentBps: 7000,
  profileSetupRewardCents: 250,
  rewardPacingWeights: { earlyBps: 10000, middleBps: 5000, finalBps: 2500 },
  checkinRewardCents: 0,
  dailySpinCapCents: 0,
  promotionalDrawEnabled: false,
  promotionalDrawLegallyApproved: false,
  promotionalDrawApprovalReference: "",
  weeklyLeaderboardPoolCents: 0,
  welcomeBonusEnabled: false,
  checkinScheduleCents: [0, 0, 0, 0, 0, 0, 0]
};

export async function getConfig() {
  if (!process.env.DATABASE_URL) return defaults;
  const entries = await prisma.appConfig.findMany();
  const config: Record<string, unknown> = { ...defaults };
  for (const item of entries) config[item.key] = item.value;
  return config as unknown as AppConfig;
}
export async function setConfig(values: Record<string, unknown>) {
  const allowed = new Set(Object.keys(defaults));
  const operations = Object.entries(values).map(([key, value]) => {
    if (!allowed.has(key)) throw new Error(`Unsupported setting: ${key}`);
    return prisma.appConfig.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
  });
  await prisma.$transaction(operations);
  return getConfig();
}
