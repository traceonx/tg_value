import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Ban, Check, CheckCircle2, Filter, ListFilter, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { Chip, TONE_CLASSES, type Tone } from '../ui/Chip';
import { StatCard } from '../ui/StatCard';
import { Select } from '../ui/Select';
import { FIELD_CLASS, Tabs } from '../ui/Tabs';
import fileApi from '../../services/api';
import type {
    TelegramAdDecision,
    TelegramAdFilterMode,
    TelegramAdRule,
    TelegramAdRuleAction,
    TelegramAdRuleKind,
    TelegramSubscription,
} from '../../services/apiTypes';
import { cn } from '../../lib/utils';
import { errorMessage } from '../../services/unknownError';
import { isUnauthorizedError } from '../../services/apiActionError';

interface SubscriptionCenterProps { onUnauthorized?: () => void; }
type Tab = 'subscriptions' | 'records';
const SUBSCRIPTION_PAGE_SIZE = 20;
const DECISION_PAGE_SIZE = 20;

const MODES: Array<{ value: TelegramAdFilterMode; labelKey: string; detailKey: string }> = [
    { value: 'off', labelKey: 'subscriptionCenter.filterModes.off.label', detailKey: 'subscriptionCenter.filterModes.off.detail' },
    { value: 'conservative', labelKey: 'subscriptionCenter.filterModes.conservative.label', detailKey: 'subscriptionCenter.filterModes.conservative.detail' },
    { value: 'aggressive', labelKey: 'subscriptionCenter.filterModes.aggressive.label', detailKey: 'subscriptionCenter.filterModes.aggressive.detail' },
];
const RULE_KINDS: Array<{ value: TelegramAdRuleKind; labelKey: string; placeholderKey: string }> = [
    { value: 'keyword', labelKey: 'subscriptionCenter.ruleKinds.keyword.label', placeholderKey: 'subscriptionCenter.ruleKinds.keyword.placeholder' },
    { value: 'domain', labelKey: 'subscriptionCenter.ruleKinds.domain.label', placeholderKey: 'subscriptionCenter.ruleKinds.domain.placeholder' },
    { value: 'username', labelKey: 'subscriptionCenter.ruleKinds.username.label', placeholderKey: 'subscriptionCenter.ruleKinds.username.placeholder' },
];

function dateLabel(value: string | null, locale: string, emptyLabel: string): string {
    if (!value) return emptyLabel;
    return new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function modeTone(mode: TelegramAdFilterMode): Tone {
    if (mode === 'conservative') return 'success';
    if (mode === 'aggressive') return 'warning';
    return 'neutral';
}

function decisionTone(decision: TelegramAdDecision['decision']): Tone {
    if (decision === 'blocked') return 'danger';
    if (decision === 'review') return 'warning';
    return 'success';
}

export function SubscriptionCenter({ onUnauthorized }: SubscriptionCenterProps) {
    const { t, i18n } = useTranslation();
    const locale = i18n.resolvedLanguage || i18n.language;
    const [tab, setTab] = useState<Tab>('subscriptions');
    const [subscriptions, setSubscriptions] = useState<TelegramSubscription[]>([]);
    const [subscriptionTotal, setSubscriptionTotal] = useState(0);
    const [subscriptionPage, setSubscriptionPage] = useState(1);
    const [summary, setSummary] = useState({ enabled: 0, protected: 0, blocked: 0, review: 0 });
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [rules, setRules] = useState<TelegramAdRule[]>([]);
    const [decisions, setDecisions] = useState<TelegramAdDecision[]>([]);
    const [decisionTotal, setDecisionTotal] = useState(0);
    const [decisionPage, setDecisionPage] = useState(1);
    const [decisionFilter, setDecisionFilter] = useState<'' | 'blocked' | 'review' | 'allow'>('');
    const [ruleKind, setRuleKind] = useState<TelegramAdRuleKind>('domain');
    const [ruleAction, setRuleAction] = useState<TelegramAdRuleAction>('block');
    const [rulePattern, setRulePattern] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const selected = subscriptions.find(item => item.id === selectedId) || null;

    const handleError = useCallback((caught: unknown, fallback: string) => {
        if (isUnauthorizedError(caught)) return void onUnauthorized?.();
        setError(errorMessage(caught, fallback));
    }, [onUnauthorized]);

    const loadSubscriptions = useCallback(async () => {
        try {
            const result = await fileApi.getSubscriptions({ limit: SUBSCRIPTION_PAGE_SIZE, offset: (subscriptionPage - 1) * SUBSCRIPTION_PAGE_SIZE });
            const items = result.subscriptions;
            setSubscriptions(items);
            setSubscriptionTotal(result.total);
            setSummary(result.summary);
            setSelectedId(current => current && items.some(item => item.id === current) ? current : items[0]?.id || null);
            setError(null);
        } catch (caught) { handleError(caught, t('subscriptionCenter.errors.subscriptions')); }
        finally { setLoading(false); }
    }, [handleError, subscriptionPage, t]);

    const loadRules = useCallback(async (subscriptionId: string) => {
        try { setRules(await fileApi.getSubscriptionAdRules(subscriptionId)); }
        catch (caught) { handleError(caught, t('subscriptionCenter.errors.rules')); }
    }, [handleError, t]);

    const loadDecisions = useCallback(async () => {
        try {
            const result = await fileApi.getSubscriptionAdDecisions({
                subscriptionId: selectedId || undefined,
                decision: decisionFilter || undefined,
                limit: DECISION_PAGE_SIZE,
                offset: (decisionPage - 1) * DECISION_PAGE_SIZE,
            });
            setDecisions(result.decisions);
            setDecisionTotal(result.total);
        } catch (caught) { handleError(caught, t('subscriptionCenter.errors.decisions')); }
    }, [decisionFilter, decisionPage, handleError, selectedId, t]);

    useEffect(() => { void loadSubscriptions(); }, [loadSubscriptions]);
    useEffect(() => { if (selectedId) void loadRules(selectedId); else setRules([]); }, [loadRules, selectedId]);
    useEffect(() => { setDecisionPage(1); }, [decisionFilter, selectedId]);
    useEffect(() => { if (tab === 'records') void loadDecisions(); }, [loadDecisions, tab]);

    const updateMode = async (mode: TelegramAdFilterMode) => {
        if (!selected) return;
        setSaving(true); setError(null);
        try {
            await fileApi.updateSubscriptionAdFilter(selected.id, mode);
            await loadSubscriptions();
        } catch (caught) { handleError(caught, t('subscriptionCenter.errors.mode')); }
        finally { setSaving(false); }
    };

    const addRule = async () => {
        if (!selected || !rulePattern.trim()) return;
        setSaving(true); setError(null);
        try {
            await fileApi.createSubscriptionAdRule(selected.id, { kind: ruleKind, action: ruleAction, pattern: rulePattern.trim() });
            setRulePattern(''); await loadRules(selected.id);
        } catch (caught) { handleError(caught, t('subscriptionCenter.errors.createRule')); }
        finally { setSaving(false); }
    };

    const toggleRule = async (rule: TelegramAdRule) => {
        if (!selected) return;
        setSaving(true);
        try { await fileApi.setSubscriptionAdRuleEnabled(selected.id, rule.id, !rule.enabled); await loadRules(selected.id); }
        catch (caught) { handleError(caught, t('subscriptionCenter.errors.updateRule')); }
        finally { setSaving(false); }
    };

    const removeRule = async (rule: TelegramAdRule) => {
        if (!selected) return;
        setSaving(true);
        try { await fileApi.deleteSubscriptionAdRule(selected.id, rule.id); await loadRules(selected.id); }
        catch (caught) { handleError(caught, t('subscriptionCenter.errors.deleteRule')); }
        finally { setSaving(false); }
    };

    const review = async (decision: TelegramAdDecision, label: 'ad' | 'normal') => {
        setSaving(true); setError(null);
        try {
            const result = await fileApi.reviewSubscriptionAdDecision(decision.id, label, true);
            if (result.restoredJobId) setError(t('subscriptionCenter.notices.restored'));
            await Promise.all([loadDecisions(), loadSubscriptions(), selectedId ? loadRules(selectedId) : Promise.resolve()]);
        } catch (caught) { handleError(caught, t('subscriptionCenter.errors.review')); }
        finally { setSaving(false); }
    };

    if (loading) return <div className="mx-auto max-w-7xl py-16 text-center text-sm text-muted-foreground">{t('subscriptionCenter.loading')}</div>;

    const subscriptionPages = Math.max(1, Math.ceil(subscriptionTotal / SUBSCRIPTION_PAGE_SIZE));
    const decisionPages = Math.max(1, Math.ceil(decisionTotal / DECISION_PAGE_SIZE));

    const Pagination = ({ page, pages, total, onChange }: { page: number; pages: number; total: number; onChange: (page: number) => void }) => (
        <div className="flex flex-col gap-2 border-t px-3 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <span>{t('subscriptionCenter.pagination.summary', { total, page, pages })}</span>
            <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onChange(page - 1)}>{t('subscriptionCenter.pagination.previous')}</Button>
                <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onChange(page + 1)}>{t('subscriptionCenter.pagination.next')}</Button>
            </div>
        </div>
    );

    return (
        <div className="mx-auto min-h-full max-w-7xl space-y-5">
            <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div>
                    <div className="flex items-center gap-2 text-sm font-medium text-primary"><ShieldCheck className="h-4 w-4" />{t('subscriptionCenter.eyebrow')}</div>
                    <h2 className="mt-1 text-2xl font-bold">{t('subscriptionCenter.title')}</h2>
                    <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t('subscriptionCenter.description')}</p>
                </div>
                <Button variant="outline" className="gap-2 self-start lg:self-auto" onClick={() => { void loadSubscriptions(); if (tab === 'records') void loadDecisions(); }}>
                    <RefreshCw className="h-4 w-4" />{t('subscriptionCenter.refresh')}
                </Button>
            </header>

            <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
                {[
                    [t('subscriptionCenter.summary.enabled'), summary.enabled, t('subscriptionCenter.summary.enabledDetail')], [t('subscriptionCenter.summary.protected'), summary.protected, t('subscriptionCenter.summary.protectedDetail')],
                    [t('subscriptionCenter.summary.blocked'), summary.blocked, t('subscriptionCenter.summary.blockedDetail')], [t('subscriptionCenter.summary.review'), summary.review, t('subscriptionCenter.summary.reviewDetail')],
                ].map(([label, value, detail]) => <StatCard key={String(label)} label={String(label)} value={value} className="p-4"><p className="text-xs text-muted-foreground">{detail}</p></StatCard>)}
            </section>

            {error && <div className={cn('flex items-start gap-2 rounded-lg px-4 py-3 text-sm', TONE_CLASSES.danger)}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}

            <Tabs label={t('subscriptionCenter.title')} value={tab} onChange={setTab} items={[
                { value: 'subscriptions', label: t('subscriptionCenter.tabs.subscriptions') },
                { value: 'records', label: t('subscriptionCenter.tabs.records') },
            ]} />

            {tab === 'subscriptions' ? (
                subscriptions.length === 0 ? <div className="flex flex-col items-center justify-center rounded-lg bg-card shadow-card py-20 text-center"><ListFilter className="h-12 w-12 text-muted-foreground/50" /><h3 className="mt-4 text-lg font-semibold">{t('subscriptionCenter.empty.title')}</h3><p className="mt-1 max-w-sm text-sm text-muted-foreground">{t('subscriptionCenter.empty.description')}</p></div> :
                <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
                    <aside className="overflow-hidden rounded-lg bg-card shadow-card">
                        <div className="max-h-[640px] space-y-2 overflow-y-auto p-2">
                        {subscriptions.map(item => (
                            <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} className={cn('w-full rounded-lg border px-3 py-3 text-left transition-colors', selectedId === item.id ? 'border-transparent bg-accent' : 'border-transparent hover:bg-muted/60')}>
                                <div className="flex items-start justify-between gap-2"><span className="truncate text-sm font-semibold">{item.title || item.source}</span><Chip tone={modeTone(item.ad_filter_mode)}>{t(MODES.find(mode => mode.value === item.ad_filter_mode)?.labelKey || 'subscriptionCenter.filterModes.off.label')}</Chip></div>
                                <p className="mt-1 truncate text-xs text-muted-foreground">{item.source_original || item.source}</p>
                                <div className="mt-2 flex gap-3 text-[11px] text-muted-foreground"><span>{t('subscriptionCenter.subscription.syncing')}</span><span>{t('subscriptionCenter.subscription.blocked', { count: item.ad_stats?.blocked_count || 0 })}</span><span>{t('subscriptionCenter.subscription.review', { count: item.ad_stats?.review_count || 0 })}</span></div>
                            </button>
                        ))}
                        </div>
                        <Pagination page={subscriptionPage} pages={subscriptionPages} total={subscriptionTotal} onChange={setSubscriptionPage} />
                    </aside>
                    {selected && <main className="space-y-5">
                        <section className="mp-glass-card rounded-[14px] p-5">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="text-lg font-semibold">{selected.title || selected.source}</h3><p className="mt-1 text-sm text-muted-foreground">{t('subscriptionCenter.subscription.lastScan', { date: dateLabel(selected.last_scan_at, locale, t('subscriptionCenter.dateUnavailable')), messageId: selected.last_message_id })}</p></div><span className={cn('self-start rounded-full border px-2.5 py-1 text-xs font-medium', selected.enabled ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/35 dark:text-emerald-300' : 'border-border bg-muted text-muted-foreground')}>{t(selected.enabled ? 'subscriptionCenter.subscription.enabled' : 'subscriptionCenter.subscription.disabled')}</span></div>
                            <div className="mt-5 grid gap-3 md:grid-cols-3">{MODES.map(mode => <button key={mode.value} disabled={saving} type="button" onClick={() => void updateMode(mode.value)} className={cn('rounded-xl border p-4 text-left transition-all duration-[180ms] disabled:opacity-60', selected.ad_filter_mode === mode.value ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'hover:border-primary/30 hover:bg-muted/30')}><div className="flex items-center justify-between"><span className="font-semibold">{t(mode.labelKey)}</span>{selected.ad_filter_mode === mode.value && <CheckCircle2 className="h-4 w-4 text-primary" />}</div><p className="mt-2 text-xs leading-5 text-muted-foreground">{t(mode.detailKey)}</p></button>)}</div>
                        </section>
                        <section className="mp-glass-card rounded-[14px] p-5">
                            <div className="flex items-center gap-2"><Filter className="h-4 w-4 text-primary" /><h3 className="font-semibold">{t('subscriptionCenter.rules.title')}</h3></div>
                            <p className="mt-1 text-sm text-muted-foreground">{t('subscriptionCenter.rules.description')}</p>
                            <div className="mt-4 grid gap-2 sm:grid-cols-[140px_140px_minmax(0,1fr)_auto]">
                                <Select
                                    value={ruleAction}
                                    onValueChange={val => setRuleAction(val as TelegramAdRuleAction)}
                                    options={[
                                        { value: 'block', label: t('subscriptionCenter.rules.actions.block') },
                                        { value: 'allow', label: t('subscriptionCenter.rules.actions.alwaysAllow') },
                                    ]}
                                />
                                <Select
                                    value={ruleKind}
                                    onValueChange={val => setRuleKind(val as TelegramAdRuleKind)}
                                    options={RULE_KINDS.map(kind => ({ value: kind.value, label: t(kind.labelKey) }))}
                                />
                                <input value={rulePattern} onChange={event => setRulePattern(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void addRule(); }} placeholder={t(RULE_KINDS.find(kind => kind.value === ruleKind)?.placeholderKey || 'subscriptionCenter.ruleKinds.domain.placeholder')} className={FIELD_CLASS} />
                                <Button disabled={saving || !rulePattern.trim()} className="gap-2" onClick={() => void addRule()}><Plus className="h-4 w-4" />{t('subscriptionCenter.rules.add')}</Button>
                            </div>
                            <div className="mt-4 divide-y rounded-xl border border-border/70">{rules.length === 0 ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t('subscriptionCenter.rules.empty')}</p> : rules.map(rule => <div key={rule.id} className="flex items-center gap-3 px-4 py-3"><button type="button" disabled={saving} onClick={() => void toggleRule(rule)} className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded border', rule.enabled ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background')}>{rule.enabled && <Check className="h-3.5 w-3.5" />}</button><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', rule.action === 'allow' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300')}>{t(rule.action === 'allow' ? 'subscriptionCenter.rules.actions.allow' : 'subscriptionCenter.rules.actions.block')}</span><span className="text-xs text-muted-foreground">{t(RULE_KINDS.find(kind => kind.value === rule.kind)?.labelKey || (rule.kind === 'template' ? 'subscriptionCenter.ruleKinds.template.label' : 'subscriptionCenter.ruleKinds.other.label'), { kind: rule.kind })}</span></div><p className="mt-1 truncate text-sm font-medium">{rule.label || rule.pattern}</p></div><Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" disabled={saving} onClick={() => void removeRule(rule)} aria-label={t('subscriptionCenter.rules.deleteAria')}><Trash2 className="h-4 w-4" /></Button></div>)}</div>
                        </section>
                    </main>}
                </div>
            ) : (
                <section className="space-y-4">
                    <div className="mp-glass-card flex flex-col gap-3 rounded-[14px] p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div><h3 className="font-semibold">{t('subscriptionCenter.records.title')}</h3><p className="mt-1 text-sm text-muted-foreground">{t('subscriptionCenter.records.description')}</p></div>
                        <Select
                            value={decisionFilter}
                            onValueChange={val => setDecisionFilter(val as typeof decisionFilter)}
                            className="sm:w-44"
                            options={[
                                { value: '', label: t('subscriptionCenter.records.filters.all') },
                                { value: 'blocked', label: t('subscriptionCenter.records.filters.blocked') },
                                { value: 'review', label: t('subscriptionCenter.records.filters.review') },
                                { value: 'allow', label: t('subscriptionCenter.records.filters.allow') },
                            ]}
                        />
                    </div>
                    {decisions.length === 0 ? <div className="mp-glass-card flex flex-col items-center justify-center rounded-[14px] py-20 text-center"><Ban className="h-12 w-12 text-muted-foreground/50" /><h3 className="mt-4 text-lg font-semibold">{t('subscriptionCenter.records.emptyTitle')}</h3><p className="mt-1 max-w-sm text-sm text-muted-foreground">{t('subscriptionCenter.records.emptyDescription')}</p></div> : <div className="mp-glass-card overflow-hidden rounded-[14px]"><div className="max-h-[720px] space-y-3 overflow-y-auto p-3">{decisions.map(item => <article key={item.id} className="rounded-xl border border-border/70 bg-background/60 p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Chip tone={decisionTone(item.decision)}>{t(`subscriptionCenter.records.decisions.${item.decision}`)} · {t('subscriptionCenter.records.score', { score: item.score })}</Chip><span className="text-xs text-muted-foreground">{item.subscription_title || item.subscription_source} · #{item.message_id} · {dateLabel(item.created_at, locale, t('subscriptionCenter.dateUnavailable'))}</span>{item.manual_label && <span className="inline-flex h-6 items-center rounded-full bg-accent px-2.5 text-xs font-medium text-accent-foreground">{t(item.manual_label === 'ad' ? 'subscriptionCenter.records.confirmedAd' : 'subscriptionCenter.records.confirmedNormal')}</span>}</div><p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6">{item.text_excerpt || t('subscriptionCenter.records.noText')}</p><div className="mt-3 flex flex-wrap gap-2">{(item.reasons || []).map((reason, index) => <span key={`${reason.code}-${index}`} className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">{reason.label}{reason.score > 0 ? ` +${reason.score}` : ` ${reason.score}`}</span>)}</div>{(item.domains?.length || item.usernames?.length) > 0 && <p className="mt-3 break-all text-xs text-muted-foreground">{[...(item.domains || []), ...(item.usernames || [])].join(' · ')}</p>}</div><div className="flex shrink-0 gap-2"><Button size="sm" variant="outline" disabled={saving} onClick={() => void review(item, 'normal')}><CheckCircle2 className="mr-1 h-4 w-4" />{t('subscriptionCenter.records.markNormal')}</Button><Button size="sm" variant="outline" disabled={saving} onClick={() => void review(item, 'ad')}><Ban className="mr-1 h-4 w-4" />{t('subscriptionCenter.records.markAd')}</Button></div></div></article>)}</div><Pagination page={decisionPage} pages={decisionPages} total={decisionTotal} onChange={setDecisionPage} /></div>}
                </section>
            )}
        </div>
    );
}
