"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, BadgeCheck, Check, Clock3, Copy, CreditCard, Flame, Gift, Home,
  LockKeyhole, LogOut, Medal, ShieldCheck, Sparkles, Trophy, UserRound,
  Users, Wallet, X, Zap, Play, ClipboardList, Star, Mail, RefreshCw
} from "lucide-react";

type Tab = "home" | "earn" | "invite" | "wallet" | "profile";
type Snapshot = {
  authenticated: boolean; unavailable?: boolean; message?: string;
  user?: { id:string; email:string; displayName?:string|null; role:string; verified:boolean; referralCode:string; balanceCents:number; currentStreak:number; lastCheckInDay?:string|null; streakActive?:boolean; completedTasks:number; referralCount:number; checkedInToday:boolean };
  config: { minimumWithdrawalCents:number; minimumStreakDays:number; minimumCompletedTasks:number; currency:string; promotionalDrawEnabled:boolean };
  activity?: {type:string;amountCents:number;createdAt:string}[];
};
type Task = {id:string;title:string;description:string;kind:string;rewardCents:number;status:string;destinationUrl?:string|null};
type ReferralData = {code:string;url:string;inviteCount:number;qualifiedCount:number;shareBps:number;leaderboard:{rank:number;user:string;qualified:number}[]};
type Withdrawal = {id:string;amountCents:number;method:string;status:string;createdAt:string;reviewNote?:string|null};
const money = (cents:number) => new Intl.NumberFormat("en-PH", {style:"currency",currency:"PHP",maximumFractionDigits:2}).format((cents||0)/100);
const friendlyDate = (value:string) => new Intl.DateTimeFormat("en-PH",{month:"short",day:"numeric"}).format(new Date(value));

function ProgressRing({value}:{value:number}) {
  return <div className="relative h-[76px] w-[76px] shrink-0">
    <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90">
      <circle cx="38" cy="38" r="31" fill="none" stroke="rgba(255,255,255,.11)" strokeWidth="7" />
      <motion.circle cx="38" cy="38" r="31" fill="none" stroke="#c5f36b" strokeWidth="7" strokeLinecap="round" strokeDasharray={195} initial={{strokeDashoffset:195}} animate={{strokeDashoffset:195-(195*Math.max(0,Math.min(100,value))/100)}} transition={{duration:1,ease:"easeOut"}} />
    </svg>
    <div className="absolute inset-0 grid place-items-center text-[13px] font-black">{Math.round(value)}%</div>
  </div>;
}
function MiniStat({label,value,icon}:{label:string;value:string;icon:ReactNode}) {
  return <div className="panel-soft rounded-2xl p-3"><div className="mb-2 flex items-center justify-between text-[#b5c2b7]"><span className="text-xs">{label}</span>{icon}</div><div className="text-lg font-black tracking-tight">{value}</div></div>;
}

export default function HomePage() {
  const [tab,setTab] = useState<Tab>("home");
  const [snapshot,setSnapshot] = useState<Snapshot|null>(null);
  const [tasks,setTasks] = useState<Task[]>([]);
  const [referrals,setReferrals] = useState<ReferralData|null>(null);
  const [withdrawals,setWithdrawals] = useState<Withdrawal[]>([]);
  const [activity,setActivity] = useState<{label:string;member:string;amountCents:number;createdAt:string}[]>([]);
  const [qr,setQr] = useState("");
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState("");
  const [showAuth,setShowAuth] = useState(false);
  const [email,setEmail] = useState("");
  const [otp,setOtp] = useState("");
  const [otpSent,setOtpSent] = useState(false);
  const [withdrawAmount,setWithdrawAmount] = useState("500");
  const [payoutName,setPayoutName] = useState("");
  const [payoutAccount,setPayoutAccount] = useState("");
  const [payoutBank,setPayoutBank] = useState("");
  const [payoutMethod,setPayoutMethod] = useState("GCASH");

  const load = useCallback(async () => {
    const [dash,taskResponse,refResponse,withdrawResponse,activityResponse] = await Promise.all([
      fetch("/api/dashboard",{cache:"no-store"}).then(r=>r.json()).catch(()=>null),
      fetch("/api/tasks",{cache:"no-store"}).then(r=>r.ok?r.json():[]).catch(()=>[]),
      fetch("/api/referrals",{cache:"no-store"}).then(r=>r.ok?r.json():null).catch(()=>null),
      fetch("/api/withdrawals",{cache:"no-store"}).then(r=>r.ok?r.json():[]).catch(()=>[]),
      fetch("/api/activity",{cache:"no-store"}).then(r=>r.ok?r.json():[]).catch(()=>[])
    ]);
    if (dash) setSnapshot(dash);
    if (Array.isArray(taskResponse)) setTasks(taskResponse);
    if (refResponse) setReferrals(refResponse);
    if (Array.isArray(withdrawResponse)) setWithdrawals(withdrawResponse);
    if (Array.isArray(activityResponse)) setActivity(activityResponse);
  },[]);
  useEffect(() => {
    const refresh = () => { void load(); };
    const initial = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 45000);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, [load]);
  useEffect(()=>{
    if (referrals?.url) QRCode.toDataURL(referrals.url,{width:220,margin:1,color:{dark:"#17251e",light:"#dff4d1"}}).then(setQr).catch(()=>setQr(""));
  },[referrals?.url]);
  useEffect(()=>{
    const ref=new URLSearchParams(window.location.search).get("ref");
    if (ref) sessionStorage.setItem("pq_referral",ref);
  },[]);

  const user = snapshot?.user;
  const config = snapshot?.config ?? {minimumWithdrawalCents:50000,minimumStreakDays:3,minimumCompletedTasks:1,currency:"PHP",promotionalDrawEnabled:false};
  const balanceCents = user?.balanceCents ?? 0;
  const threshold = config.minimumWithdrawalCents || 50000;
  const progress = Math.min(100,balanceCents/threshold*100);
  const milestonesMet = Boolean(user?.verified && user.streakActive && (user.currentStreak??0)>=config.minimumStreakDays && (user.completedTasks??0)>=config.minimumCompletedTasks);
  const canWithdraw = Boolean(user && milestonesMet && balanceCents>=threshold);
  const refresh = async (success?:string) => { await load(); if (success) setMessage(success); };
  const action = async (key:string,url:string,body?:unknown) => {
    setBusy(key); setMessage("");
    try { const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined}); const data=await response.json(); if(!response.ok) throw new Error(data.error??"Something went wrong."); return data; }
    catch(error) { setMessage(error instanceof Error?error.message:"Request failed."); return null; }
    finally { setBusy(""); }
  };
  const handleCheckin = async () => { const data=await action("checkin","/api/checkin"); if(data) await refresh(`Day ${data.streakDay} claimed. ${data.rewardCents?money(data.rewardCents)+" added to your balance.":"Your streak is updated. Cash rewards are available when promotional funds are allocated."}`); };
  const handleChest = async () => { const data=await action("chest","/api/chest"); if(data) await refresh(`You found ${money(data.rewardCents)}!`); };
  const signInRequest = async (event:FormEvent) => {
    event.preventDefault(); setBusy("auth"); setMessage("");
    try {
      if(!otpSent){ const referralCode=sessionStorage.getItem("pq_referral")??undefined; const response=await fetch("/api/auth/request-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,referralCode})}); const data=await response.json(); if(!response.ok) throw new Error(data.error); setOtpSent(true); setMessage("Check your inbox for your six-digit code."); }
      else { const response=await fetch("/api/auth/verify-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,code:otp})}); const data=await response.json(); if(!response.ok) throw new Error(data.error); setShowAuth(false); setOtpSent(false); setOtp(""); await refresh("You're signed in. Welcome to PerkQuest!"); }
    } catch(error){setMessage(error instanceof Error?error.message:"Sign-in failed.");}
    finally{setBusy("");}
  };
  const startTask = async (task:Task) => {
    // Open synchronously during the click gesture so browsers do not block the partner tab after the API round-trip.
    const popup = window.open("about:blank", "_blank");
    if (popup) popup.opener = null;
    const data=await action(task.id,`/api/tasks/${task.id}/start`);
    if(data){
      setMessage(data.message);
      if(data.destinationUrl){
        const safe=new URL(data.destinationUrl,window.location.origin);
        if(safe.protocol === "https:") { if(popup) popup.location.href=safe.toString(); else window.location.assign(safe.toString()); }
        else popup?.close();
      } else popup?.close();
      await load();
    } else popup?.close();
  };
  const saveProfile = async (event:FormEvent) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const formData = new FormData(form);
    const displayName = String(formData.get("displayName") ?? "").trim();
    const data=await action("profile","/api/profile",{displayName});
    if(data){ await refresh(data.rewardCents?`Profile saved. ${money(data.rewardCents)} funded profile reward added.`:"Profile saved. Your profile milestone is complete."); }
  };
  const submitWithdrawal = async (event:FormEvent) => {
    event.preventDefault();
    const cents=Math.round(Number(withdrawAmount)*100);
    if(!Number.isFinite(cents)||cents<=0){setMessage("Enter a valid amount.");return;}
    const data=await action("withdraw","/api/withdrawals",{amountCents:cents,method:payoutMethod,recipientName:payoutName,accountNumber:payoutAccount,bankName:payoutBank});
    if(data){setMessage("Withdrawal request submitted. Your amount is reserved while an administrator reviews it.");setPayoutAccount("");setPayoutBank("");await load();}
  };
  const copyReferral = async () => { if(!referrals?.url) return; await navigator.clipboard.writeText(referrals.url); setMessage("Invite link copied."); };
  const logout = async () => { await fetch("/api/auth/logout",{method:"POST"}); await refresh("You have signed out."); setTab("home"); };

  const nav:[Tab,string,ReactNode][] = [["home","Home",<Home key="nav-home" size={19}/>],["earn","Earn",<Zap key="nav-earn" size={19}/>],["invite","Invite",<Users key="nav-invite" size={19}/>],["wallet","Wallet",<Wallet key="nav-wallet" size={19}/>],["profile","Profile",<UserRound key="nav-profile" size={19}/>]];

  return <main className="relative mx-auto min-h-dvh max-w-[480px] overflow-hidden border-x border-white/[.035] bg-[#0d1713]/90 pb-28 shadow-[0_0_100px_rgba(0,0,0,.35)]">
    <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[.05] bg-[#101b17]/90 px-5 py-4 backdrop-blur-xl">
      <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-[15px] bg-[#c5f36b] text-[#17251b] shadow-[0_5px_20px_rgba(197,243,107,.18)]"><Sparkles size={22} strokeWidth={2.6}/></div><div><div className="text-[15px] font-black tracking-[-.04em]">perk<span className="text-[#c5f36b]">quest</span></div><div className="text-[9px] font-bold uppercase tracking-[.2em] text-[#7f9185]">Earn with purpose</div></div></div>
      <div className="flex items-center gap-2"><span className="rounded-full border border-[#c5f36b]/20 bg-[#c5f36b]/[.07] px-3 py-1.5 text-[10px] font-bold tracking-wide text-[#c5f36b]">BETA</span><button aria-label="Refresh data" onClick={()=>void refresh()} className="grid h-9 w-9 place-items-center rounded-full text-[#9eafa2] hover:bg-white/5"><RefreshCw size={16}/></button></div>
    </header>

    {message && <motion.div initial={{opacity:0,y:-8}} animate={{opacity:1,y:0}} className="mx-4 mt-3 flex items-start gap-2 rounded-2xl border border-[#c5f36b]/20 bg-[#c5f36b]/[.07] px-3 py-3 text-[12px] leading-5 text-[#d9f2bd]"><ShieldCheck size={16} className="mt-0.5 shrink-0"/><span className="flex-1">{message}</span><button aria-label="Dismiss message" onClick={()=>setMessage("")}><X size={15}/></button></motion.div>}

    <div className="px-4 pt-5">
      <AnimatePresence mode="wait">
        {tab==="home" && <motion.section key="home" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-8}} transition={{duration:.2}}>
          <div className="mb-5 flex items-center justify-between"><div><div className="text-xs text-[#9ba99e]">{user?`Good to see you, ${user.displayName?.split(" ")[0]||"Quest member"}`:"Your next reward starts here"}</div><h1 className="mt-1 text-[26px] font-black tracking-[-.05em]">Let&apos;s make today <span className="text-[#c5f36b]">count.</span></h1></div><div className="grid h-11 w-11 place-items-center rounded-2xl border border-white/10 bg-white/[.04] text-[#c5f36b]"><Flame size={22}/></div></div>
          <section className="relative overflow-hidden rounded-[28px] border border-[#c5f36b]/20 bg-[radial-gradient(circle_at_85%_10%,rgba(197,243,107,.22),transparent_32%),linear-gradient(135deg,#293f32,#17261f_62%,#14201b)] p-5 shadow-[0_18px_50px_rgba(0,0,0,.22)]">
            <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full border border-[#c5f36b]/10"/><div className="absolute -right-1 top-6 h-24 w-24 rounded-full border border-[#c5f36b]/10"/>
            <div className="relative"><div className="flex items-center justify-between"><span className="text-[10px] font-extrabold uppercase tracking-[.2em] text-[#c5f36b]">Your available rewards</span><span className="rounded-full border border-white/10 bg-black/10 px-2.5 py-1 text-[9px] text-[#b9c8bb]">PHP wallet</span></div><div className="mt-2 flex items-end gap-2"><motion.div key={balanceCents} initial={{y:6,opacity:.5}} animate={{y:0,opacity:1}} className="text-[37px] font-black leading-none tracking-[-.06em]">{money(balanceCents)}</motion.div><span className="pb-1 text-[10px] text-[#b9c8bb]">confirmed balance</span></div>
              <div className="mt-5 flex items-center justify-between gap-3"><div><div className="text-xs font-bold">Cashout progress</div><div className="mt-1 text-[10px] text-[#afbeb1]">{money(balanceCents)} of {money(threshold)} minimum</div></div><ProgressRing value={progress}/></div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/25"><motion.div className="h-full rounded-full bg-gradient-to-r from-[#c5f36b] to-[#72e1b4]" initial={{width:0}} animate={{width:`${progress}%`}} transition={{duration:1,ease:"easeOut"}}/></div>
              <div className="mt-2 flex justify-between text-[9px] font-medium text-[#a9b8ac]"><span>{money(balanceCents)} credited</span><span>Minimum ₱{(threshold/100).toLocaleString("en-PH")}</span></div>
            </div>
          </section>

          {!user && <div className="panel mt-4 rounded-3xl p-4"><div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#c5f36b]/10 text-[#c5f36b]"><Mail size={21}/></div><div className="min-w-0 flex-1"><div className="text-sm font-bold">Create your free account</div><div className="mt-0.5 text-[11px] text-[#9eaca1]">Verify your email to track verified rewards.</div></div></div><button onClick={()=>setShowAuth(true)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#c5f36b] px-4 py-3 text-xs font-black text-[#17251b]">Continue with email <ArrowRight size={15}/></button></div>}

          <div className="mt-5 grid grid-cols-2 gap-3"><MiniStat label="Current streak" value={`${user?.currentStreak??0} days`} icon={<Flame size={16} className="text-orange-300"/>}/><MiniStat label="Verified tasks" value={`${user?.completedTasks??0}`} icon={<BadgeCheck size={16} className="text-[#c5f36b]"/>}/></div>

          <section className="panel mt-5 rounded-[26px] p-4"><div className="flex items-center justify-between"><div><div className="flex items-center gap-2"><Flame size={17} className="text-[#ffb56e]"/><h2 className="text-[15px] font-extrabold">7-day check-in streak</h2></div><p className="mt-1 text-[10px] text-[#9eaca1]">Build a habit. Rewards depend on the funded daily schedule.</p></div><span className="rounded-full bg-[#ffb56e]/10 px-2.5 py-1 text-[10px] font-bold text-[#ffbf80]">{user?.currentStreak??0}/7</span></div>
            <div className="mt-4 grid grid-cols-7 gap-1.5">{Array.from({length:7},(_,i)=>{const done=(user?.currentStreak??0)>i;return <div key={i} className={`flex flex-col items-center gap-1.5 rounded-xl py-2 ${done?"bg-[#c5f36b]/10 text-[#c5f36b]":"bg-white/[.035] text-[#76887c]"}`}><div className={`grid h-7 w-7 place-items-center rounded-full ${done?"bg-[#c5f36b] text-[#16241b]":"border border-white/10"}`}>{done?<Check size={14}/>:<span className="text-[10px] font-bold">{i+1}</span>}</div><span className="text-[9px] font-bold">D{i+1}</span></div>})}</div>
            <button disabled={!user||user.checkedInToday||busy==="checkin"} onClick={()=>void handleCheckin()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#c5f36b] px-4 py-3 text-xs font-black text-[#18271b]">{busy==="checkin"?"Claiming…":user?.checkedInToday?"Today's check-in claimed":"Claim today's check-in"}<ArrowRight size={15}/></button>
          </section>

          <section className="mt-4 overflow-hidden rounded-[26px] border border-[#83dfc1]/15 bg-[radial-gradient(circle_at_90%_0%,rgba(102,223,191,.16),transparent_35%),linear-gradient(135deg,#1c3832,#182a26)] p-4"><div className="flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#83dfc1]/10 text-[#83dfc1]"><Gift size={24}/></div><div className="flex-1"><div className="flex items-center gap-2"><h2 className="text-[15px] font-extrabold">Daily mystery chest</h2><span className="rounded-md bg-[#83dfc1]/10 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wide text-[#83dfc1]">Promo</span></div><p className="mt-1 text-[10px] leading-4 text-[#a9c1b8]">Chance-based prizes are paused until legal approval and sponsor funding are confirmed.</p></div></div><button disabled={!user||!config.promotionalDrawEnabled||busy==="chest"} onClick={()=>void handleChest()} className="mt-4 w-full rounded-2xl border border-[#83dfc1]/20 bg-[#83dfc1]/10 py-3 text-xs font-extrabold text-[#a6f0d9]">{config.promotionalDrawEnabled?"Open today's chest":"Coming soon — approval required"}</button></section>

          <section className="mt-6"><div className="mb-3 flex items-center justify-between"><h2 className="text-[15px] font-extrabold">Live community activity</h2><span className="flex items-center gap-1.5 text-[9px] text-[#80d8ae]"><span className="h-1.5 w-1.5 rounded-full bg-[#80d8ae]"/> Verified only</span></div>
            <div className="panel rounded-3xl p-3">{activity.length?activity.map((item,i)=><div key={`${item.createdAt}-${i}`} className="flex items-center gap-3 border-b border-white/[.05] py-3 last:border-0"><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#c5f36b]/10 text-[#c5f36b]">{item.label.includes("payout")?<ArrowDownToLine size={16}/>:<BadgeCheck size={16}/>}</div><div className="min-w-0 flex-1"><div className="text-[11px] font-bold">{item.member} · {item.label}</div><div className="mt-0.5 text-[9px] text-[#849388]">{friendlyDate(item.createdAt)}</div></div><span className="text-xs font-black text-[#c5f36b]">{money(item.amountCents)}</span></div>):<div className="px-3 py-6 text-center"><div className="mx-auto grid h-10 w-10 place-items-center rounded-2xl bg-white/[.04] text-[#87988c]"><Clock3 size={18}/></div><p className="mt-2 text-[11px] font-bold">Verified activity will appear here</p><p className="mt-1 text-[10px] text-[#87988c]">No completed partner tasks or paid withdrawals yet.</p></div>}</div>
          </section>
        </motion.section>}

        {tab==="earn" && <motion.section key="earn" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-8}}><div className="mb-5"><div className="text-[10px] font-black uppercase tracking-[.2em] text-[#c5f36b]">Earn hub</div><h1 className="mt-1 text-[27px] font-black tracking-[-.05em]">Small tasks. <span className="text-[#c5f36b]">Real rewards.</span></h1><p className="mt-1 text-[11px] leading-5 text-[#9eaca1]">Choose partner activities and earn after their completion is verified.</p></div>
          <div className="mb-4 rounded-2xl border border-[#83dfc1]/15 bg-[#83dfc1]/[.06] p-3"><div className="flex gap-2 text-[#a6f0d9]"><ShieldCheck size={16}/><span className="text-[10px] font-semibold">Rewards are funded by advertising and partner sponsorships. A task is not payable until the partner confirms valid completion and revenue.</span></div></div>
          <div className="grid grid-cols-3 gap-2"><MiniStat label="Video ads" value="Video" icon={<Play size={14}/>}/><MiniStat label="Offers" value="CPA" icon={<ClipboardList size={14}/>}/><MiniStat label="Sponsors" value="Views" icon={<Star size={14}/>}/></div>
          <div className="mt-5 space-y-3">{tasks.length?tasks.map(task=><div key={task.id} className="panel rounded-3xl p-4"><div className="flex items-start gap-3"><div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#c5f36b]/10 text-[#c5f36b]">{task.kind==="REWARDED_VIDEO"?<Play size={19}/>:task.kind==="CPA_OFFER"?<ClipboardList size={19}/>:<Sparkles size={19}/>}</div><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><div><div className="text-sm font-bold">{task.title}</div><div className="mt-1 text-[10px] leading-4 text-[#98a89b]">{task.description}</div></div><div className="whitespace-nowrap rounded-full bg-[#c5f36b]/10 px-2.5 py-1 text-[10px] font-black text-[#c5f36b]">{money(task.rewardCents)}</div></div><button disabled={!user||["PENDING","COMPLETED"].includes(task.status)||busy===task.id} onClick={()=>void startTask(task)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white/[.07] py-2.5 text-[10px] font-extrabold text-[#e5efe4]">{task.status==="COMPLETED"?"Completed":task.status==="PENDING"?"Awaiting partner verification":busy===task.id?"Opening…":"Start task"}<ArrowUpRight size={13}/></button></div></div></div>):<div className="panel rounded-3xl px-5 py-10 text-center"><div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#c5f36b]/10 text-[#c5f36b]"><Zap size={24}/></div><h3 className="mt-3 text-sm font-bold">Partner tasks are being connected</h3><p className="mx-auto mt-2 max-w-[270px] text-[10px] leading-5 text-[#94a398]">Rewarded video, CPA offers and sponsored views will appear after advertiser postbacks are tested and verified.</p></div>}</div>
          <p className="mt-4 text-center text-[9px] leading-4 text-[#74847a]">Task availability, eligibility and reward value are controlled by the sponsor. PerkQuest does not guarantee a minimum number of offers.</p>
        </motion.section>}

        {tab==="invite" && <motion.section key="invite" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-8}}><div className="mb-5"><div className="text-[10px] font-black uppercase tracking-[.2em] text-[#c5f36b]">Invite & earn</div><h1 className="mt-1 text-[27px] font-black tracking-[-.05em]">Quest together.</h1><p className="mt-1 text-[11px] leading-5 text-[#9eaca1]">Invite friends. Earn when they complete their first verified partner activity.</p></div>
          <div className="relative overflow-hidden rounded-[28px] border border-[#c5f36b]/20 bg-[radial-gradient(circle_at_85%_5%,rgba(197,243,107,.2),transparent_38%),linear-gradient(130deg,#344b32,#1c3027)] p-5"><div className="absolute -right-7 -bottom-14 h-40 w-40 rounded-full border border-[#c5f36b]/10"/><div className="relative"><div className="flex items-center gap-2 text-[#d9f7a7]"><Users size={17}/><span className="text-[10px] font-black uppercase tracking-[.18em]">Your referral link</span></div><div className="mt-3 rounded-2xl border border-white/10 bg-black/15 p-3"><div className="text-[9px] text-[#b8c9b6]">Invite code</div><div className="mt-1 flex items-center justify-between"><span className="text-xl font-black tracking-[.15em]">{referrals?.code??user?.referralCode??"—"}</span><button onClick={()=>void copyReferral()} className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-[#c5f36b]"><Copy size={15}/></button></div></div><button onClick={()=>void copyReferral()} disabled={!referrals} className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#c5f36b] py-3 text-xs font-black text-[#17251b]">Copy invite link <ArrowRight size={15}/></button></div></div>
          <div className="mt-4 grid grid-cols-2 gap-3"><MiniStat label="Friends invited" value={`${referrals?.inviteCount??user?.referralCount??0}`} icon={<Users size={15}/>}/><MiniStat label="Qualified referrals" value={`${referrals?.qualifiedCount??0}`} icon={<BadgeCheck size={15}/>}/></div>
          <div className="panel mt-4 rounded-3xl p-4"><div className="flex items-center justify-between"><div><h3 className="text-sm font-extrabold">Share your QR code</h3><p className="mt-1 text-[10px] text-[#91a094]">Friends can scan to join with your code.</p></div><Gift size={19} className="text-[#c5f36b]"/></div><div className="mt-4 flex justify-center rounded-2xl bg-[#dff4d1] p-4">{qr?<img src={qr} width={176} height={176} alt="Your PerkQuest referral QR code"/>:<div className="grid h-44 w-44 place-items-center text-xs text-[#213328]">Sign in to generate your QR</div>}</div></div>
          <div className="panel mt-4 rounded-3xl p-4"><div className="flex items-center justify-between"><h3 className="text-sm font-extrabold">How referral rewards work</h3><ShieldCheck size={17} className="text-[#c5f36b]"/></div><div className="mt-3 space-y-3 text-[10px] leading-5 text-[#a2b0a4]"><div className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/10 font-black text-[#c5f36b]">1</span><p>Your friend verifies their account using your referral link.</p></div><div className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/10 font-black text-[#c5f36b]">2</span><p>They complete a qualifying revenue-generating partner task.</p></div><div className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/10 font-black text-[#c5f36b]">3</span><p>Your bounty and direct revenue share are calculated from confirmed net partner revenue.</p></div></div><div className="mt-3 rounded-xl bg-white/[.04] p-3 text-[10px] text-[#c4d3c5]">Current configured direct referral share: <b className="text-[#c5f36b]">{((referrals?.shareBps??1250)/100).toFixed(2)}%</b> of eligible net partner revenue.</div></div>
          <div className="panel mt-4 rounded-3xl p-4"><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-extrabold">Weekly invite leaderboard</h3><Trophy size={18} className="text-[#f4c66e]"/></div>{referrals?.leaderboard?.length?referrals.leaderboard.map(item=><div key={item.rank} className="flex items-center gap-3 border-b border-white/[.05] py-2.5 last:border-0"><span className="grid h-7 w-7 place-items-center rounded-lg bg-white/[.05] text-[10px] font-black">{item.rank}</span><span className="flex-1 text-[11px] font-bold">{item.user}</span><span className="text-[10px] text-[#9dac9f]">{item.qualified} qualified</span></div>):<div className="py-5 text-center text-[10px] text-[#87968b]">No qualified invites this week yet.</div>}<p className="mt-2 text-[9px] text-[#718177]">Weekly prizes are distributed only from a funded and capped marketing pool.</p></div>
        </motion.section>}

        {tab==="wallet" && <motion.section key="wallet" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-8}}><div className="mb-5"><div className="text-[10px] font-black uppercase tracking-[.2em] text-[#c5f36b]">Your wallet</div><h1 className="mt-1 text-[27px] font-black tracking-[-.05em]">Money, made <span className="text-[#c5f36b]">clear.</span></h1><p className="mt-1 text-[11px] leading-5 text-[#9eaca1]">Your balance is the total of verified rewards less pending withdrawals.</p></div>
          <div className="panel rounded-[26px] p-5"><div className="flex items-center justify-between"><span className="text-[10px] font-black uppercase tracking-[.18em] text-[#91a296]">Available balance</span><Wallet size={18} className="text-[#c5f36b]"/></div><div className="mt-2 text-[34px] font-black tracking-[-.06em]">{money(balanceCents)}</div><div className="mt-4 flex items-center justify-between text-[10px] text-[#9aa99d]"><span>Minimum withdrawal</span><b className="text-[#e8f0e5]">{money(threshold)}</b></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-black/30"><motion.div className="h-full rounded-full bg-[#c5f36b]" animate={{width:`${progress}%`}}/></div><div className="mt-2 text-right text-[10px] font-bold text-[#c5f36b]">{progress.toFixed(1)}% complete</div></div>
          <div className="panel mt-4 rounded-3xl p-4"><div className="flex items-center justify-between"><h3 className="text-sm font-extrabold">Withdrawal unlock checklist</h3><LockKeyhole size={17} className="text-[#c5f36b]"/></div><div className="mt-3 space-y-3">{[{label:"Verified email",done:!!user?.verified,detail:"Confirm your email address"},{label:`${config.minimumStreakDays}-day active streak`,done:Boolean(user?.streakActive&&(user?.currentStreak??0)>=config.minimumStreakDays),detail:`Current streak: ${user?.currentStreak??0} days`},{label:`${config.minimumCompletedTasks} verified partner task(s)`,done:(user?.completedTasks??0)>=config.minimumCompletedTasks,detail:`Completed: ${user?.completedTasks??0}`},{label:`Reach ${money(threshold)}`,done:balanceCents>=threshold,detail:`Current balance: ${money(balanceCents)}`}].map((item,i)=><div key={i} className="flex items-center gap-3"><div className={`grid h-7 w-7 place-items-center rounded-full ${item.done?"bg-[#c5f36b] text-[#142019]":"bg-white/[.06] text-[#819186]"}`}>{item.done?<Check size={15}/>:<span className="text-[10px] font-bold">{i+1}</span>}</div><div className="flex-1"><div className="text-[11px] font-bold">{item.label}</div><div className="mt-0.5 text-[9px] text-[#8e9e92]">{item.detail}</div></div><div className={`h-1.5 w-1.5 rounded-full ${item.done?"bg-[#c5f36b]":"bg-[#5f6d63]"}`}/></div>)}</div></div>
          <div className="panel mt-4 rounded-3xl p-4"><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-extrabold">Request a withdrawal</h3><ArrowDownToLine size={17} className="text-[#c5f36b]"/></div>{!user?<button onClick={()=>setShowAuth(true)} className="w-full rounded-xl bg-[#c5f36b] py-3 text-xs font-black text-[#17251b]">Sign in to continue</button>:<form onSubmit={submitWithdrawal} className="space-y-3"><label className="block text-[10px] font-bold text-[#9eaca1]">Amount (PHP)<input value={withdrawAmount} onChange={e=>setWithdrawAmount(e.target.value)} type="number" min={(threshold/100).toFixed(2)} step="0.01" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm text-white"/></label><label className="block text-[10px] font-bold text-[#9eaca1]">Payout method<select value={payoutMethod} onChange={e=>setPayoutMethod(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#142019] px-3 py-3 text-sm text-white"><option value="GCASH">GCash</option><option value="MAYA">Maya</option><option value="BANK">Bank transfer</option></select></label>{payoutMethod==="BANK"&&<label className="block text-[10px] font-bold text-[#9eaca1]">Bank name<input value={payoutBank} onChange={e=>setPayoutBank(e.target.value)} required maxLength={80} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm text-white" placeholder="Bank name"/></label>}<label className="block text-[10px] font-bold text-[#9eaca1]">Account holder name<input value={payoutName} onChange={e=>setPayoutName(e.target.value)} required maxLength={100} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm text-white" placeholder="Full name"/></label><label className="block text-[10px] font-bold text-[#9eaca1]">Account / mobile number<input value={payoutAccount} onChange={e=>setPayoutAccount(e.target.value)} required maxLength={80} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm text-white" placeholder="09XX XXX XXXX"/></label><button disabled={!canWithdraw||busy==="withdraw"} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#c5f36b] py-3 text-xs font-black text-[#17251b]">{busy==="withdraw"?"Submitting…":canWithdraw?"Request withdrawal":"Complete unlock requirements"}<ArrowRight size={15}/></button><p className="text-[9px] leading-4 text-[#7f9084]">Payout details are encrypted at rest. The requested amount is reserved until the payout is approved and marked paid, or the request is rejected.</p></form>}</div>
          <div className="panel mt-4 rounded-3xl p-4"><h3 className="text-sm font-extrabold">Withdrawal history</h3>{withdrawals.length?withdrawals.map(w=><div key={w.id} className="flex items-center gap-3 border-b border-white/[.05] py-3 last:border-0"><div className="grid h-9 w-9 place-items-center rounded-xl bg-white/[.05] text-[#a9b7ab]"><CreditCard size={16}/></div><div className="flex-1"><div className="text-[11px] font-bold">{w.method} · {money(w.amountCents)}</div><div className="mt-0.5 text-[9px] text-[#849388]">{friendlyDate(w.createdAt)}{w.reviewNote?` · ${w.reviewNote}`:""}</div></div><span className={`rounded-full px-2 py-1 text-[8px] font-black ${w.status==="PAID"?"bg-[#c5f36b]/10 text-[#c5f36b]":w.status==="REJECTED"?"bg-red-400/10 text-red-300":"bg-amber-300/10 text-amber-200"}`}>{w.status}</span></div>):<div className="py-5 text-center text-[10px] text-[#87968b]">No withdrawal requests yet.</div>}</div>
          <div className="mt-4 rounded-2xl border border-white/[.07] bg-white/[.025] p-3 text-[10px] leading-5 text-[#9eaca1]">Your rewards are funded by advertising revenue and partner sponsorships. Withdrawals are subject to verification, activity rules and available funds.</div>
        </motion.section>}

        {tab==="profile" && <motion.section key="profile" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-8}}><div className="mb-5"><div className="text-[10px] font-black uppercase tracking-[.2em] text-[#c5f36b]">Your account</div><h1 className="mt-1 text-[27px] font-black tracking-[-.05em]">Player profile.</h1></div>
          <div className="panel rounded-[26px] p-5"><div className="flex items-center gap-4"><div className="grid h-14 w-14 place-items-center rounded-[20px] bg-[#c5f36b] text-[#18271d]"><UserRound size={26}/></div><div className="min-w-0 flex-1"><div className="truncate text-base font-black">{user?.displayName||user?.email||"Guest player"}</div><div className="mt-1 truncate text-[10px] text-[#9eaca1]">{user?.email??"Sign in to save your progress"}</div></div>{user?.verified&&<BadgeCheck className="text-[#c5f36b]" size={20}/>}</div><div className="mt-4 grid grid-cols-2 gap-2"><MiniStat label="Member since" value={user?"Active":"—"} icon={<Medal size={15}/>}/><MiniStat label="Referral code" value={user?.referralCode??"—"} icon={<Users size={15}/>}/></div>{user&&<form key={user.id} onSubmit={saveProfile} className="mt-4 rounded-2xl border border-white/10 bg-black/10 p-3"><label className="block text-[10px] font-bold text-[#a4b2a6]">Display name<input name="displayName" defaultValue={user.displayName ?? ""} minLength={2} maxLength={60} required className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm text-white" placeholder="Your name"/></label><button disabled={busy==="profile"||!user.verified} className="mt-3 w-full rounded-xl bg-[#c5f36b] py-3 text-xs font-black text-[#17251b]">{busy==="profile"?"Saving…":"Save profile"}</button><p className="mt-2 text-[9px] text-[#819086]">Complete your profile once. Any profile reward is paid only from the funded promotional pool.</p></form>}{!user?<button onClick={()=>setShowAuth(true)} className="mt-4 w-full rounded-xl bg-[#c5f36b] py-3 text-xs font-black text-[#17251b]">Sign in / Create account</button>:<button onClick={()=>void logout()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[.04] py-3 text-xs font-bold text-[#e6eee4]"><LogOut size={15}/> Sign out</button>}</div>
          <div className="panel mt-4 rounded-3xl p-4"><h3 className="text-sm font-extrabold">Account & trust</h3><div className="mt-3 space-y-3 text-[10px] text-[#a5b2a7]"><div className="flex items-center gap-2"><ShieldCheck size={15} className="text-[#c5f36b]"/> Email OTP verification</div><div className="flex items-center gap-2"><LockKeyhole size={15} className="text-[#c5f36b]"/> Encrypted payout details</div><div className="flex items-center gap-2"><BadgeCheck size={15} className="text-[#c5f36b]"/> Server-confirmed partner rewards</div></div></div>
          {user?.role==="ADMIN"&&<a href="/admin" className="mt-4 flex items-center justify-between rounded-2xl border border-[#c5f36b]/20 bg-[#c5f36b]/[.07] p-4 text-xs font-bold text-[#d9f7a7]">Open admin control panel <ArrowUpRight size={16}/></a>}
          <p className="mt-5 text-center text-[9px] text-[#6f8075]">PerkQuest Beta · Rewards are not guaranteed income.</p>
        </motion.section>}
      </AnimatePresence>
    </div>

    <nav className="safe-bottom fixed bottom-0 left-1/2 z-40 flex w-full max-w-[480px] -translate-x-1/2 items-center justify-around border-t border-white/[.07] bg-[#101b17]/95 px-2 pt-2.5 backdrop-blur-xl">
      {nav.map(([id,label,icon])=><button key={id} onClick={()=>{setTab(id);setMessage("");}} className={`flex min-w-[58px] flex-col items-center gap-1 rounded-xl px-2 py-1.5 transition ${tab===id?"text-[#c5f36b]":"text-[#75857a]"}`}><span className={`grid h-8 w-10 place-items-center rounded-xl ${tab===id?"bg-[#c5f36b]/10":""}`}>{icon}</span><span className={`text-[9px] font-bold ${tab===id?"text-[#c5f36b]":""}`}>{label}</span></button>)}
    </nav>

    <AnimatePresence>{showAuth&&<motion.div initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center" onClick={()=>{setShowAuth(false);setMessage("");}}><motion.div initial={{y:35,opacity:0}} animate={{y:0,opacity:1}} exit={{y:35,opacity:0}} onClick={e=>e.stopPropagation()} className="w-full max-w-[450px] rounded-[28px] border border-white/10 bg-[#17241e] p-5 shadow-2xl"><div className="flex items-center justify-between"><div><div className="text-[10px] font-black uppercase tracking-[.2em] text-[#c5f36b]">PerkQuest account</div><h2 className="mt-1 text-xl font-black">{otpSent?"Check your email":"Welcome to the quest"}</h2></div><button onClick={()=>setShowAuth(false)} className="grid h-9 w-9 place-items-center rounded-xl bg-white/[.06]"><X size={17}/></button></div><p className="mt-2 text-[11px] leading-5 text-[#9eaca1]">{otpSent?`Enter the six-digit code sent to ${email}.`:"Use a verified email address. We will send you a one-time sign-in code."}</p><form onSubmit={signInRequest} className="mt-4 space-y-3"><label className="block text-[10px] font-bold text-[#a4b2a6]">Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required disabled={otpSent} autoComplete="email" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm text-white disabled:opacity-50" placeholder="you@example.com"/></label>{otpSent&&<label className="block text-[10px] font-bold text-[#a4b2a6]">6-digit code<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,"").slice(0,6))} required autoComplete="one-time-code" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-lg tracking-[.4em] text-white" placeholder="000000"/></label>}<button disabled={busy==="auth"} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#c5f36b] py-3 text-xs font-black text-[#17251b]">{busy==="auth"?"Please wait…":otpSent?"Verify & sign in":"Send sign-in code"}<ArrowRight size={15}/></button>{otpSent&&<button type="button" onClick={()=>{setOtpSent(false);setOtp("");}} className="w-full py-2 text-[10px] font-bold text-[#9eaca1]">Use another email address</button>}</form><p className="mt-3 text-[9px] leading-4 text-[#74847a]">By continuing, you agree to use one account and submit genuine activity. Automated, duplicate or self-referral activity may be disqualified.</p></motion.div></motion.div>}</AnimatePresence>
  </main>;
}
