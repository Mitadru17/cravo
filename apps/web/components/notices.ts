"use client";

import { useEffect, useState } from "react";
import { api } from "./data";
import { navPaths, type Notice } from "./phase3-data";

const eventName="cravo-notices-updated";
export function publishNotices(identity:string, rows:Notice[]) {
  window.dispatchEvent(new CustomEvent(eventName,{detail:{identity,rows}}));
}

/** Defer background work until the core account data has loaded; pause in background tabs. */
export function useNoticeRefresh(identity:string | undefined, ready:boolean, pageOwnsInitialRefresh:boolean) {
  const [state,setState]=useState<{identity:string;rows:Notice[]}|null>(null);
  useEffect(()=>{
    if (!identity) return;
    const receive=(event:Event)=>{
      const detail=(event as CustomEvent<{identity:string; rows:Notice[]}>).detail;
      if(detail.identity===identity) setState(detail);
    };
    window.addEventListener(eventName,receive);
    return ()=>window.removeEventListener(eventName,receive);
  },[identity]);

  useEffect(()=>{
    if (!identity || !ready) return;
    const owner=identity;
    let active=true;
    let pending:AbortController | null=null;
    let lastAttempt=0;
    const key="cravo-notices:"+identity;
    async function refresh() {
      if(document.hidden || pending || Date.now()-lastAttempt<45_000) return;
      lastAttempt=Date.now();
      const stop=new AbortController();pending=stop;
      try {
        const {notices:rows,delivery_enabled}=await api<{notices:Notice[];delivery_enabled:boolean}>("food/notices/refresh","POST",undefined,stop.signal);
        if (!active || stop.signal.aborted) return;
        setState({identity:owner,rows});
        if (!delivery_enabled || !("Notification" in window) || Notification.permission!=="granted") return;
        const delivered=new Set<string>(JSON.parse(localStorage.getItem(key) ?? "[]"));
        for (const row of rows.filter(row=>!row.read&&!delivered.has(row.key)&&Date.now()-Date.parse(row.occurred_at)<4*60_000).slice(0,2)) {
          const alert=new Notification(row.title,{tag:row.key});
          alert.onclick=()=>{window.focus();if(navPaths.has(row.path))window.location.assign(row.path);};
          delivered.add(row.key);
        }
        localStorage.setItem(key,JSON.stringify([...delivered].slice(-60)));
      } catch { /* In-app history remains available if browser delivery is blocked. */ }
      finally {if(pending===stop)pending=null;}
    }
    const first=window.setTimeout(()=>void refresh(),pageOwnsInitialRefresh?60_000:1200);
    const timer=window.setInterval(()=>void refresh(),60_000);
    const visibility=()=>{if(!document.hidden)void refresh();};
    document.addEventListener("visibilitychange",visibility);
    return ()=>{active=false;pending?.abort();window.clearTimeout(first);window.clearInterval(timer);document.removeEventListener("visibilitychange",visibility);};
  },[identity,ready,pageOwnsInitialRefresh]);
  return state?.identity===identity ? state?.rows ?? [] : [];
}
