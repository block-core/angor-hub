import { StatPlaceholderComponent } from '../../components/stat-placeholder.component';
import { Component, OnInit, OnDestroy, inject, signal, computed, effect, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  IndexedProject,
  IndexerService,
} from '../../services/indexer.service';
import { CommonModule } from '@angular/common';
import { BreadcrumbComponent } from '../../components/breadcrumb.component';
import {
  ProjectUpdate,
  RelayService,
} from '../../services/relay.service';
import {
  NDKEvent,
  NDKKind,
  NDKUser,
  NDKUserProfile,
  profileFromEvent,
} from '@nostr-dev-kit/ndk';
import { AgoPipe } from '../../pipes/ago.pipe';
import { ImagePopupComponent } from '../../components/image-popup.component';
import { NetworkService } from '../../services/network.service';
import { PaymentNavigationService } from '../../services/payment-navigation.service';
import { ExternalIdentity, FaqItem } from '../../models/models';
import { UtilsService } from '../../services/utils.service';
import { ProfileComponent } from '../../components/profile.component';
import { BitcoinUtilsService } from '../../services/bitcoin.service';
import { TitleService } from '../../services/title.service';
import { MarkdownModule } from 'ngx-markdown';

import { DenyService } from '../../services/deny.service';

import { ShareModalComponent, ShareData } from '../../components/share-modal.component';
import { nip19 } from 'nostr-tools';
import { MetaService } from '../../services/meta.service';
import { InvestorService, InvestmentInfo, OnChainProjectStats } from '../../services/investor.service';

@Component({
  selector: 'app-project',
  standalone: true,  
  imports: [
    StatPlaceholderComponent,
    RouterModule,
    CommonModule,
    BreadcrumbComponent,
    AgoPipe,
    RouterModule,
    ImagePopupComponent,
    ProfileComponent,
    MarkdownModule,
    ShareModalComponent,
  ],
  templateUrl: './project.component.html',
  styles: [`
    /* Status cards — ported faithfully from the Angor Prototype (brand greens are
       fixed hex, identical in light + dark, per the design system). */
    .opportunity-card {
      background-image: linear-gradient(135deg, #2d5a3d 0%, #4a8f5f 100%);
      color: #fff;
    }
    .success-card {
      background-image: linear-gradient(135deg, #4B7C5A 0%, #3d6448 100%);
      color: #fff;
    }
    .opportunity-invest-btn {
      background: #fff;
      color: #2d5a3d;
    }
    .opportunity-invest-btn:hover:not(:disabled) {
      background: #f5f5f5;
      transform: translateY(-1px);
    }
    .opportunity-invest-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    /* Project Statistics + stat cards — bitcoin/amber theme, ported faithfully
       from the prototype. Default = dark theme; light overridden below. */
    .stats-detail-card {
      background: linear-gradient(to bottom right, rgba(234, 88, 12, 0.15), rgba(251, 191, 36, 0.15));
      border: 1px solid rgba(234, 88, 12, 0.3);
    }
    :host-context(html[data-theme="light"]) .stats-detail-card {
      background: linear-gradient(to bottom right, #fff7ed, #fef3c7);
      border-color: #fed7aa;
    }
    .bitcoin-icon-circle {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: linear-gradient(135deg, #F7931A 0%, #FFA500 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      box-shadow: 0 4px 12px rgba(247, 147, 26, 0.3);
    }
    .stats-card-title {
      color: #fdba74;
      font-weight: 700;
    }
    :host-context(html[data-theme="light"]) .stats-card-title {
      color: #92400e;
    }
    .stat-card {
      background: rgba(42, 42, 42, 0.7);
      border: 2px solid rgba(234, 88, 12, 0.3);
      border-radius: 12px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      transition: all 0.2s ease;
      backdrop-filter: blur(10px);
    }
    .stat-card:hover {
      transform: translateY(-2px);
      border-color: rgba(234, 88, 12, 0.5);
    }
    :host-context(html[data-theme="light"]) .stat-card {
      background: rgba(255, 255, 255, 0.7);
      border-color: rgba(253, 186, 116, 0.4);
    }
    .stat-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 12px;
    }
    .stat-label {
      font-size: 13px;
      font-weight: 600;
      color: #fdba74;
      line-height: 1.3;
    }
    :host-context(html[data-theme="light"]) .stat-label {
      color: #92400e;
    }
    .stat-icon {
      color: #fbbf24;
      opacity: 0.8;
      flex-shrink: 0;
    }
    :host-context(html[data-theme="light"]) .stat-icon {
      color: #f59e0b;
      opacity: 0.7;
    }
    .stat-value {
      font-weight: 700;
      color: #fafafa;
      line-height: 1.25;
      word-break: break-word;
    }
    :host-context(html[data-theme="light"]) .stat-value {
      color: #1a1a1a;
    }

    :host ::ng-deep .prose img {
      display: block !important;
      margin-left: auto !important;
      margin-right: auto !important;
      max-width: 100% !important;
      height: auto !important;
      border-radius: 12px !important;
    }
    
    
    :host ::ng-deep .prose figure {
      text-align: center !important;
      margin: 2rem 0 !important;
    }
    
    :host ::ng-deep .prose figcaption {
      text-align: center !important;
      font-style: italic !important;
      color: var(--text-secondary) !important;
      margin-top: 0.5rem !important;
    }
    
    @media (max-width: 640px) {
      :host ::ng-deep .prose img {
        margin: 1.5rem auto !important;
        border-radius: 8px !important;
      }
    }
    
    @media (min-width: 1024px) {
      :host ::ng-deep .prose img {
        max-width: 80% !important;
        margin: 3rem auto !important;
      }
    }
  `],
})
export class ProjectComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  indexer = inject(IndexerService);
  private relay = inject(RelayService);
  private subscriptions: { unsubscribe: () => void }[] = [];
  public networkService = inject(NetworkService);
  private paymentNavigation = inject(PaymentNavigationService);
  public utils = inject(UtilsService);
  public bitcoin = inject(BitcoinUtilsService);
  public title = inject(TitleService);
  private denyService = inject(DenyService);
  private metaService = inject(MetaService);
  private investorService = inject(InvestorService);

  // On-chain stats computed from raw blockchain data
  onChainStats = signal<OnChainProjectStats | null>(null);
  loadingOnChainStats = signal<boolean>(false);
  onChainStatsError = signal<string | null>(null);

  constructor() {
    // Reload after the user recovers via the global unavailable-indexer popup.
    let lastRecovery = this.indexer.recoveryTick();
    effect(() => {
      const tick = this.indexer.recoveryTick();
      if (tick === lastRecovery) return;
      lastRecovery = tick;
      untracked(() => { void this.retryLoadProject(); });
    });
    // Update meta tags when project data changes
    effect(() => {
      const project = this.project();
      const shareData = this.shareData();

      if (project && shareData) {
        this.metaService.updateMetaTags({
          title: shareData.title,
          description: shareData.description,
          image: shareData.imageUrl || 'https://angor.io/assets/angor-hub-social.png',
          url: shareData.url,
          type: 'website'
        });
      }
    });
  }

  // UI state
  bannerLoaded = signal<boolean>(false);
  profileLoaded = signal<boolean>(false);

  // Collapsible sections (ported from prototype Project Details / Nostr cards)
  isDetailsCollapsed = signal<boolean>(false);
  isNostrCollapsed = signal<boolean>(true);

  // Sticky "Invest" button in the sub-nav fades in once scrolled past the top section
  showStickyInvest = signal<boolean>(false);
  private onScroll = (): void => {
    this.showStickyInvest.set(window.scrollY > 360);
  };

  reloadPage(): void {
    window.location.reload();
  }

  async retryLoadProject(): Promise<void> {
    this.indexer.error.set(null);
    if (this.projectId) {
      const project = await this.indexer.fetchProject(this.projectId);
      if (project) {
        this.project.set(project);
        // Always load full on-chain stats (including founder spend & penalties)
        this.loadOnChainStats();
      }
    }
  }

  project = signal<IndexedProject | null>(null);
  projectId = '';
  isDenied = signal<boolean>(false);

  // Add these new signals for badge verification
  memberBadges = signal<Map<string, boolean>>(new Map());
  loadingMemberBadges = signal<boolean>(false);

  /**
   * Loads on-chain stats by querying the raw blockchain data via the
   * mempool.space-compatible API. This replaces the Angor-specific
   * indexer endpoints that are no longer available.
   */
  async loadOnChainStats(): Promise<void> {
    if (!this.projectId || this.loadingOnChainStats()) return;

    this.loadingOnChainStats.set(true);
    this.onChainStatsError.set(null);

    try {
      const stats = await this.investorService.getProjectOnChainStats(
        this.projectId,
        this.project()?.details
      );

      if (!stats) throw new Error('Investment values unavailable');
      this.onChainStats.set(stats);

      // Update the project's stats with on-chain data
      const project = this.project();
      if (project) {
        project.stats = {
          investorCount: stats.investorCount,
          amountInvested: stats.amountInvested,
          amountSpentSoFarByFounder: stats.amountSpentSoFarByFounder,
          amountInPenalties: stats.amountInPenalties,
          countInPenalties: stats.countInPenalties,
        };
        // Trigger reactivity
        this.project.set({ ...project });
      }
    } catch (err) {
      console.error('[ProjectComponent] Error loading on-chain stats:', err);
      this.onChainStatsError.set('Failed to load on-chain investor data.');
    } finally {
      this.loadingOnChainStats.set(false);
    }
  }

  tabs = [
    { id: 'project', label: 'Project', icon: 'description' },
    { id: 'faq', label: 'FAQ', icon: 'help_outline' },
    { id: 'updates', label: 'Updates', icon: 'campaign' },
    // { id: 'comments', label: 'Comments', icon: 'chat_bubble_outline' },
  ];
  activeTab = 'project';
  updates = signal<NDKEvent[]>([]);
  comments = signal<NDKEvent[]>([]);
  faqItems = signal<FaqItem[]>([]);

  // Only FAQ entries with an actual question — filters out blank/placeholder
  // items so the empty state shows instead of an empty accordion row.
  validFaqItems = computed(() =>
    this.faqItems().filter((f) => (f.question ?? '').trim().length > 0)
  );

  // FAQ accordion open/closed state (ported from prototype)
  openFaqs = signal<Set<number>>(new Set<number>());
  toggleFaq(index: number): void {
    const open = new Set(this.openFaqs());
    if (open.has(index)) {
      open.delete(index);
    } else {
      open.add(index);
    }
    this.openFaqs.set(open);
  }
  isFaqOpen(index: number): boolean {
    return this.openFaqs().has(index);
  }

  loadingUpdates = signal<boolean>(false);
  loadingComments = signal<boolean>(false);
  loadingFaq = signal<boolean>(false);
  errorUpdates = signal<string | null>(null);
  errorComments = signal<string | null>(null);
  errorFaq = signal<string | null>(null);

  showImagePopup = false;
  currentSlide = 0;
  selectedImage: string | null = null;
  failedBannerImage = signal<boolean>(false);
  failedProfileImage = signal<boolean>(false);
  failedMediaImages = signal<Set<string>>(new Set<string>());
  failedMediaVideos = signal<Set<string>>(new Set<string>()); // New signal for video errors  
  showShareModal = signal<boolean>(false);

  shareData = computed<ShareData>(() => {
    const project = this.project();
    if (!project) {
      return {
        title: 'Project on Angor',
        description: 'Check out this project on Angor',
        url: `${window.location.origin}/project/${this.projectId}`,
        projectId: this.projectId
      };
    }

    const about = project.metadata?.about;
    let description = 'Check out this project on Angor';
    if (about && about.length > 0) {
      const plainText = about.replace(/[#*_`~[\]()]/g, '').replace(/<[^>]*>/g, '');
      description = plainText.length > 100 ? plainText.substring(0, 100) + '...' : plainText;
    } else {
      description = `${project.metadata?.name || project.metadata?.displayName || 'This project'} on Angor`;
    }

    return {
      title: project.metadata?.name || project.metadata?.displayName || 'Project on Angor',
      description: description,
      url: `${window.location.origin}/project/${this.projectId}`,
      imageUrl: project.metadata?.['picture'],
      projectId: this.projectId
    };
  });

  public projectDuration = computed(() => {
    const start = this.project()?.details?.startDate;
    const end = this.project()?.details?.expiryDate;

    if (!start || !end || end <= start) {
      return null;
    }

    const startDate = new Date(start * 1000);
    const endDate = new Date(end * 1000);
    const diffMillis = endDate.getTime() - startDate.getTime();

    const diffDays = Math.floor(diffMillis / (1000 * 60 * 60 * 24));
    const diffMonths = Math.floor(diffDays / 30.44);
    const diffYears = Math.floor(diffDays / 365.25);

    if (diffYears >= 1) {
      const remainingMonths = Math.floor((diffDays % 365.25) / 30.44);
      let durationStr = `${diffYears} year${diffYears > 1 ? 's' : ''}`;
      if (remainingMonths > 0) {
        durationStr += ` ${remainingMonths} month${remainingMonths > 1 ? 's' : ''}`;
      }
      return durationStr;
    } else if (diffMonths >= 1) {
      return `${diffMonths} month${diffMonths > 1 ? 's' : ''}`;
    } else if (diffDays >= 1) {
      return `${diffDays} day${diffDays > 1 ? 's' : ''}`;
    } else {
      return 'Less than a day';
    }
  });

  public payoutDate = computed<number | undefined>(() => {
    const details = this.project()?.details;
    if (details?.projectType !== 1) return undefined;
    return details.stages?.[0]?.releaseDate;
  });

  public projectNpub = computed(() => {
    const hex = this.project()?.details?.nostrPubKey;
    if (!hex) return null;
    try {
      return nip19.npubEncode(hex);
    } catch {
      return null;
    }
  });

  public showNostrPopup = signal(false);

  public nostrClients = computed(() => {
    const npub = this.projectNpub();
    if (!npub) return [];
    return [
      { name: 'Nostria', icon: 'public', url: `https://nostria.app/p/${npub}` },
      { name: 'Primal', icon: 'diamond', url: `https://primal.net/p/${npub}` },
      { name: 'Snort', icon: 'bolt', url: `https://snort.social/p/${npub}` },
      { name: 'Coracle', icon: 'water', url: `https://coracle.social/${npub}` },
      { name: 'YakiHonne', icon: 'local_fire_department', url: `https://yakihonne.com/profile/${npub}` },
      { name: 'Amethyst', icon: 'smartphone', url: `https://njump.me/${npub}` },
    ];
  });

  async setActiveTab(tabId: string) {
    this.activeTab = tabId;
    if (tabId === 'updates' && this.updates().length === 0 && !this.loadingUpdates() && !this.errorUpdates()) {
      this.fetchUpdates();
    }
    if (tabId === 'faq' && this.faqItems().length === 0 && !this.loadingFaq() && !this.errorFaq()) {
      this.fetchFaq();
    }

    // Fetch member badges when project tab is active and members exist
    if (tabId === 'project' && this.project()?.members?.length && this.memberBadges().size === 0) {
      await this.fetchMemberBadges();
    }
  }

  async fetchFaq() {
    if (!this.project()?.details?.nostrPubKey) return;

    this.loadingFaq.set(true);
    this.errorFaq.set(null);
    try {
      const ndk = await this.relay.ensureConnected();
      const filter = {
        kinds: [NDKKind.AppSpecificData],
        authors: [this.project()!.details!.nostrPubKey],
        '#d': ['angor:faq'],
        limit: 1,
      };

      const event = await ndk.fetchEvent(filter);

      if (event && event.content) {
        try {
          const parsedFaq = JSON.parse(event.content);
          if (Array.isArray(parsedFaq)) {
            this.faqItems.set(parsedFaq);
          } else {
            console.warn('FAQ content is not an array:', parsedFaq);
            this.faqItems.set([]);
            this.errorFaq.set('Invalid FAQ format received.');
          }
        } catch (parseError) {
          console.error('Error parsing FAQ content:', parseError);
          this.faqItems.set([]);
          this.errorFaq.set('Failed to parse FAQ data.');
        }
      } else {
        this.faqItems.set([]);
      }
    } catch (error) {
      console.error('Error fetching FAQ:', error);
      this.errorFaq.set('Could not load FAQ. Please try again later.');
    } finally {
      this.loadingFaq.set(false);
    }
  }

  async fetchUpdates() {
    if (!this.project()?.details?.nostrPubKey) return;

    this.loadingUpdates.set(true);
    this.errorUpdates.set(null);
    try {
      const ndk = await this.relay.ensureConnected();
      const filter = {
        kinds: [1],
        authors: [this.project()!.details!.nostrPubKey],
        // '#t': ['angor-update'],
        limit: 50,
      };

      const events = await ndk.fetchEvents(filter);

      const sortedEvents = Array.from(events).sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));
      this.updates.set(sortedEvents);
    } catch (error) {
      console.error('Error fetching updates:', error);
      this.errorUpdates.set('Could not load updates. Please try again later.');
    } finally {
      this.loadingUpdates.set(false);
    }
  }

  async fetchComments() {
    if (!this.project()?.details?.nostrPubKey) return;

    this.loadingComments.set(true);
    this.errorComments.set(null);
    try {
      const ndk = await this.relay.ensureConnected();

      const filter = {
        kinds: [1],
        '#p': [this.project()!.details!.nostrPubKey],

        limit: 50,
      };

      const events = await ndk.fetchEvents(filter);

      const sortedEvents = Array.from(events).sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));
      this.comments.set(sortedEvents);
    } catch (error) {
      console.error('Error fetching comments:', error);
      this.errorComments.set('Could not load comments. Please try again later.');
    } finally {
      this.loadingComments.set(false);
    }
  }


  isFavorite() {
    const favorites = JSON.parse(
      localStorage.getItem('angor-hub-favorites') || '[]'
    );
    return favorites.includes(this.projectId);
  }

  toggleFavorite() {
    const favorites = JSON.parse(
      localStorage.getItem('angor-hub-favorites') || '[]'
    );
    const index = favorites.indexOf(this.projectId);

    if (index === -1) {
      favorites.push(this.projectId);
    } else {
      favorites.splice(index, 1);
    }

    localStorage.setItem('angor-hub-favorites', JSON.stringify(favorites));
  }

  reportProject() {
    this.router.navigate(['/report', this.projectId]);
  }

  user: NDKUser | undefined;

  profileEvent?: NDKEvent;

  projectEvent?: NDKEvent;

  getDTags(event: NDKEvent): { tag: string }[] {
    if (!event.tags) return [];

    return event.tags
      .filter((tag) => tag[0] === 'd')
      .map((tag) => ({
        tag: tag[1],
      }));
  }

  async ngOnInit() {
    window.scrollTo(0, 0);
    window.addEventListener('scroll', this.onScroll, { passive: true });

    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.router.navigate(['/']);
      return;
    }

    this.projectId = id;

    // Start the on-chain lookup right away (plain HTTP) when the project is not
    // already loaded, so it overlaps relay connection and the deny-list fetch
    // instead of waiting behind them. The result is only used after the deny list
    // is loaded (below), so filtering is unchanged.
    const earlyLookup = this.indexer.getProject(id) ? undefined : this.indexer.fetchProject(id);
    earlyLookup?.catch(() => undefined); // errors are surfaced where it is awaited below

    // Ensure deny list is fresh from Nostr before filtering.
    // The actual deny check (by founderKey) happens after the project data is fetched below.
    await this.denyService.loadDenyList();


    let projectData: IndexedProject | undefined | null =
      this.indexer.getProject(id);

    try {

      if (!projectData) {
        projectData = await (earlyLookup ?? this.indexer.fetchProject(id));
      }


      if (projectData && await this.denyService.isFounderKeyDenied(projectData.founderKey)) {
        this.isDenied.set(true);
        this.project.set(null);
        this.title.setTitle('Project Not Available');
        console.warn(`Access denied for project after fetch: ${this.projectId}`);
        return;
      }

      if (projectData) {
        console.log('Project Data:  ', projectData);

        this.project.set(projectData);


        // Always load full on-chain stats on the detail page.
        // The explore page sets lightweight stats (investorCount + amountInvested)
        // but leaves amountSpentSoFarByFounder and amountInPenalties as 0 because
        // computing those requires expensive outspend analysis. The detail page
        // needs the full stats so we always call loadOnChainStats() here.
        this.loadOnChainStats();

        if (!projectData.details) {
          // Guard: only fetch from Nostr if we have a valid event ID
          // Note: actual fetchData call is deferred until after subscriptions are set up
        } else {
          this.user = new NDKUser({
            pubkey: projectData.details.nostrPubKey,
            relayUrls: this.relay.relayUrls(),
          });
        }


        const projectSub = this.relay.projectUpdates.subscribe((event) => {
          if (!event) {
            return;
          }

          const details: ProjectUpdate = JSON.parse(event.content);

          if (details.projectIdentifier == id) {
            if (this.projectEvent) {
              if (this.projectEvent.created_at! > event.created_at!) {
                {
                  return;
                }
              }
            }

            this.projectEvent = event;

            // Update through signal to avoid closure divergence
            const current = this.project()!;
            current.details = details;
            current.details_created_at = event.created_at;

            this.user = new NDKUser({
              pubkey: details.nostrPubKey,
              relayUrls: this.relay.relayUrls(),
            });

            // Trigger signal reactivity so the template updates
            this.project.set({ ...current });

            // Re-trigger stats now that details are available
            this.loadOnChainStats();

            this.relay.fetchProfile([details.nostrPubKey]);
            this.relay.fetchContent([details.nostrPubKey]);
          }
        });


        const profileSub = this.relay.profileUpdates.subscribe((event) => {
          if (!event) {
            return;
          }

          const update: NDKUserProfile = profileFromEvent(event);

          const current = this.project();
          if (event.pubkey == current?.details?.nostrPubKey) {
            if (this.profileEvent) {
              if (this.profileEvent.created_at! > event.created_at!) {
                {
                  return;
                }
              }
            }

            this.profileEvent = event;

            // Only reset image-load state when the URL actually changes. If the
            // banner/picture URL is unchanged, the cached <img> never re-fires its
            // (load) event, so resetting the flag would leave it stuck at opacity-0
            // (image loads, then disappears).
            const prevBanner = current.metadata?.banner;
            const prevPicture = current.metadata?.['picture'];
            current.metadata = update;

            if (update?.banner !== prevBanner) {
              this.failedBannerImage.set(false);
              this.bannerLoaded.set(false);
            }
            if (update?.['picture'] !== prevPicture) {
              this.failedProfileImage.set(false);
              this.profileLoaded.set(false);
            }

            this.title.setTitle(update.name);

            current.externalIdentities =
              this.utils.getExternalIdentities(event);
            current.externalIdentities_created_at = event.created_at;

            // Trigger signal reactivity so the template updates
            this.project.set({ ...current });
          }
        });

        const contentSub = this.relay.contentUpdates.subscribe((event) => {
          const getTag = this.getDTags(event);

          if (getTag.length === 0) {
            return;
          }

          const tag = getTag[0].tag;
          const project = this.project()!;

          if (tag == 'angor:project') {
            project.content = event.content;
            project.content_created_at = event.created_at;
          } else if (tag == 'angor:media') {
            project.media = JSON.parse(event.content);
            project.media_created_at = event.created_at;
          } else if (tag == 'angor:members') {
            // Currently the Angor project members are stored as npubs, this may change in the future.
            const npubs = JSON.parse(event.content).pubkeys.filter((pubkey: string) => pubkey && pubkey.trim() !== '');

            if (npubs.length > 0) {
              if (npubs[0].startsWith('npub')) {
                project.members = npubs.map((npub: string) => {
                  const decoded = nip19.decode(npub);
                  return decoded.data as string;
                });
              } else {
                project.members = JSON.parse(event.content).pubkeys;
              }
            }

            project.members_created_at = event.created_at;

            // Fetch member badges when members are loaded and project tab is active
            if (this.activeTab === 'project' && project.members?.length) {
              this.fetchMemberBadges();
            }
          } else {
            console.warn('Unknown tag:', tag);
          }

          // Trigger signal reactivity so the template updates
          this.project.set({ ...project });
        });

        this.subscriptions.push(projectSub, profileSub, contentSub);

        console.log('Subscriptions: ', this.subscriptions);

        // Fetch data from relays AFTER subscriptions are set up
        // to avoid race conditions where events arrive before we're listening.
        if (!projectData.details) {
          if (projectData.nostrEventId) {
            this.relay.fetchData([projectData.nostrEventId]);
          }
        } else {
          this.relay.fetchProfile([projectData.details.nostrPubKey]);
          this.relay.fetchContent([projectData.details.nostrPubKey]);
        }

        if (this.project()?.metadata?.name) {
          this.title.setTitle(this.project()?.metadata?.name);
        }


      } else {

        if (!this.isDenied()) {
          this.noProjectFoundYet = true;
          this.title.setTitle('Project Not Found');
        }
      }
    } catch (error) {
      console.error('Error loading project:', error);
      if (!this.isDenied()) {
        this.noProjectFoundYet = true;
        this.title.setTitle('Error Loading Project');
      }
    }
  }

  noProjectFoundYet = false;

  trackById(index: number, item: FaqItem) {
    return item.id;
  }

  ngOnDestroy() {

    window.removeEventListener('scroll', this.onScroll);

    this.subscriptions.forEach((sub) => sub.unsubscribe());
    this.subscriptions = [];


    this.project.set(null);
  }


  formatDate(timestamp: number | undefined): string {
    if (!timestamp) return 'N/A';
    return new Date(timestamp * 1000).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  isProjectNotStarted(): boolean {
    const startDate = this.project()?.details?.startDate;
    if (!startDate) return false;
    return Date.now() < startDate * 1000;
  }


  isProjectStarted(): boolean {
    const startDate = this.project()?.details?.startDate;
    if (!startDate) return false;
    return Date.now() >= startDate * 1000;
  }

  isProjectEnded(): boolean {
    const expiryDate = this.project()?.details?.expiryDate;
    if (!expiryDate) return false;
    return Date.now() > expiryDate * 1000;
  }

  isProjectSuccessful(): boolean {

    const amountInvested = this.project()?.stats?.amountInvested ?? 0;
    const targetAmount = this.project()?.details?.targetAmount ?? 0;


    if (targetAmount === 0) return false;

    return amountInvested >= targetAmount;
  }

  isProjectFailed(): boolean {

    if (!this.isProjectEnded()) return false;

    const amountInvested = this.project()?.stats?.amountInvested ?? 0;
    const targetAmount = this.project()?.details?.targetAmount ?? 0;


    if (targetAmount === 0) return true;

    return amountInvested < targetAmount;
  }

  /**
   * Determines if investment is currently possible (project has not ended AND not yet successful).
   */
  canInvest(): boolean {
    return !this.isProjectEnded();
  }

  getRemainingTimeText(expiryDate: number | undefined): string {
    if (!expiryDate) return 'Ending soon';

    const now = Date.now();
    const expiryMillis = expiryDate * 1000;
    const diffMillis = expiryMillis - now;

    if (diffMillis <= 0) {
      return 'Ended';
    }

    const diffSeconds = Math.floor(diffMillis / 1000);
    const diffMinutes = Math.floor(diffSeconds / 60);
    const diffHours = Math.floor(diffMinutes / 60);
    const diffDays = Math.floor(diffHours / 24);
    const diffWeeks = Math.floor(diffDays / 7);
    const diffMonths = Math.floor(diffDays / 30);

    if (diffDays < 1) {
      if (diffHours > 1) {
        return `Ends in ${diffHours} hours`;
      } else if (diffHours === 1) {
        return `Ends in 1 hour`;
      } else if (diffMinutes > 1) {
        return `Ends in ${diffMinutes} minutes`;
      } else {
        return 'Ending soon';
      }
    } else if (diffDays === 1) {
      return '1 day remaining';
    } else if (diffDays < 7) {
      return `${diffDays} days remaining`;
    } else if (diffWeeks === 1) {
      return 'About a week remaining';
    } else if (diffWeeks < 4) {
      return `About ${diffWeeks} weeks remaining`;
    } else if (diffMonths === 1) {
      return 'About a month remaining';
    } else if (diffMonths < 12) {
      return `About ${diffMonths} months remaining`;
    } else {
      const diffYears = Math.floor(diffMonths / 12);
      return diffYears === 1 ? 'About a year remaining' : `About ${diffYears} years remaining`;
    }
  }

  getFundingPercentage(): number {
    const amountInvested = this.project()?.stats?.amountInvested ?? 0;
    const targetAmount = this.project()?.details?.targetAmount;
    if (!targetAmount || targetAmount <= 0) return 0;
    return Number(((amountInvested / targetAmount) * 100).toFixed(1));
  }

  /** Whether the project has a positive funding target/goal. */
  hasTarget(): boolean {
    const t = this.project()?.details?.targetAmount;
    return !!t && t > 0;
  }

  openInvestWindow() {
    const projectId = this.project()?.projectIdentifier;
    if (!projectId) {
      console.error('Project identifier is missing.');
      return;
    }

    this.paymentNavigation.open(projectId);
  }

  getWithdrawnPercentage(): number {
    const withdrawn = (this.project()?.stats?.amountInPenalties ?? 0);
    const invested = (this.project()?.stats?.amountInvested ?? 1);
    if (invested === 0) return 0;
    return Number(((withdrawn / invested) * 100).toFixed(1));
  }

  prevSlide() {
    if (!this.project()?.media) return;
    this.currentSlide =
      (this.currentSlide - 1 + this.project()!.media!.length) %
      this.project()!.media!.length;
  }

  nextSlide() {
    if (!this.project()?.media) return;
    this.currentSlide = (this.currentSlide + 1) % this.project()!.media!.length;
  }

  formatNpub(pubkey: string): string {
    return pubkey.substring(0, 8) + '...' + pubkey.substring(pubkey.length - 8);
  }

  copyToClipboard(text: string | undefined | null): void {
    if (!text) return;

    navigator.clipboard.writeText(text).then(
      () => {
        console.log('Copied to clipboard');
        const button = document.activeElement as HTMLElement;
        if (button) {
          const originalInnerText = button.innerHTML;
          button.innerHTML = '<span class="material-icons text-lg">check</span>';
          setTimeout(() => {
            button.innerHTML = originalInnerText;
          }, 1000);
        }
      },
      (err) => {
        console.error('Could not copy text: ', err);
      }
    );
  }

  openImagePopup(imageUrl: string): void {
    this.selectedImage = imageUrl;
    this.showImagePopup = true;
  }

  handleMediaError(imageUrl: string): void {
    const failedImages = this.failedMediaImages();
    failedImages.add(imageUrl);
    this.failedMediaImages.set(new Set(failedImages));
  }

  handleVideoError(videoUrl: string): void {
    const failedVideos = this.failedMediaVideos();
    failedVideos.add(videoUrl);
    this.failedMediaVideos.set(new Set(failedVideos));
  }

  hasMediaFailed(imageUrl: string): boolean {
    return this.failedMediaImages().has(imageUrl);
  }

  hasVideoFailed(videoUrl: string): boolean {
    return this.failedMediaVideos().has(videoUrl);
  }

  isStageCompleted(stageIndex: number): boolean {
    const stages = this.project()?.details?.stages;
    if (!stages || !stages[stageIndex]) return false;

    const now = Date.now();
    
    if (stageIndex === stages.length - 1) {
      const expiryDate = this.project()?.details?.expiryDate;
      if (expiryDate) {
        return now > expiryDate * 1000;
      }
      return false;
    }
    
    const nextStage = stages[stageIndex + 1];
    if (nextStage) {
      return now >= nextStage.releaseDate * 1000;
    }
    
    return false;
  }

  isCurrentStage(stageIndex: number): boolean {
    const stages = this.project()?.details?.stages;
    if (!stages || !stages.length) return false;

    if (this.isProjectNotStarted()) return false;

    const currentStage = stages[stageIndex];
    if (!currentStage) return false;

    const now = Date.now();
    const stageReleaseTime = currentStage.releaseDate * 1000;

    if (now < stageReleaseTime) return false;

    if (this.isStageCompleted(stageIndex)) return false;

    if (stageIndex === stages.length - 1) return true;

    const nextStage = stages[stageIndex + 1];
    if (nextStage) {
      const nextStageReleaseTime = nextStage.releaseDate * 1000;
      return now < nextStageReleaseTime;
    }

    return false;
  }

  getCurrentStageProgress(): number {
    const stages = this.project()?.details?.stages;
    if (!stages) return 0;

    for (let i = 0; i < stages.length; i++) {
      if (this.isCurrentStage(i)) {
        const stage = stages[i];
        
        const stageStartTime = stage.releaseDate * 1000;
        
        let stageEndTime: number;
        if (i < stages.length - 1) {
          stageEndTime = stages[i + 1].releaseDate * 1000;
        } else {
          const expiryDate = this.project()?.details?.expiryDate;
          if (expiryDate) {
            stageEndTime = expiryDate * 1000;
          } else {
            stageEndTime = stageStartTime + (30 * 24 * 60 * 60 * 1000);
          }
        }
        
        const currentTime = Date.now();

        if (currentTime <= stageStartTime) return 0;
        if (currentTime >= stageEndTime) return 100;

        const totalDuration = stageEndTime - stageStartTime;
        const elapsed = currentTime - stageStartTime;

        return Math.min(100, Math.max(0, Math.round((elapsed / totalDuration) * 100)));
      }
    }

    return 0;
  }

  getOverallStageProgress(): number {
    const stages = this.project()?.details?.stages;
    if (!stages || !stages.length) return 0;

    let completedPercentage = 0;
    let currentStageContribution = 0;

    for (let i = 0; i < stages.length; i++) {
      if (this.isStageCompleted(i)) {
        completedPercentage += stages[i].amountToRelease;
      } else if (this.isCurrentStage(i)) {
        currentStageContribution = (stages[i].amountToRelease * this.getCurrentStageProgress()) / 100;
        break;
      }
    }

    return Math.min(100, Math.round(completedPercentage + currentStageContribution));
  }

  calculateStageAmount(percentage: number): string {
    const targetAmount = this.project()?.details?.targetAmount ?? 0;
    const amount = (targetAmount * percentage) / 100;
    return this.bitcoin.toBTC(amount);
  }

  getStageRemainingTimeText(releaseDate: number): string {
    if (!releaseDate) return '';

    const now = Date.now();
    const releaseMillis = releaseDate * 1000;

    if (now > releaseMillis) {
      return 'Completed';
    }

    const diffMillis = releaseMillis - now;
    const diffDays = Math.floor(diffMillis / (1000 * 60 * 60 * 24));

    if (diffDays < 1) {
      const diffHours = Math.floor(diffMillis / (1000 * 60 * 60));
      return diffHours <= 0 ? 'Soon' : `${diffHours}h remaining`;
    } else if (diffDays === 1) {
      return '1 day remaining';
    } else if (diffDays < 30) {
      return `${diffDays} days remaining`;
    } else {
      const diffMonths = Math.floor(diffDays / 30);
      return diffMonths === 1 ? '1 month remaining' : `${diffMonths} months remaining`;
    }
  }

  /**
   * Checks if the provided URL is a YouTube video URL.
   * Supports youtube.com/watch, youtu.be, and youtube.com/embed formats
   */
  isYouTubeUrl(url: string): boolean {
    if (!url) return false;

    // Regular expressions to match various YouTube URL formats
    const patterns = [
      /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.?be)\/watch\?v=([^&]+)/i,
      /^(https?:\/\/)?(www\.)?(youtu\.?be)\/([^?]+)/i,
      /^(https?:\/\/)?(www\.)?(youtube\.com)\/embed\/([^?]+)/i
    ];

    return patterns.some(pattern => pattern.test(url));
  }

  /**
   * Extracts the video ID from a YouTube URL and returns the embed URL
   */
  getYouTubeEmbedUrl(url: string): string {
    if (!url) return '';

    let videoId = '';

    // Extract video ID from youtube.com/watch?v=VIDEO_ID
    const watchMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&?]+)/i);
    if (watchMatch && watchMatch[1]) {
      videoId = watchMatch[1];
    }

    if (!videoId) {
      console.error('Could not extract YouTube video ID from URL:', url);
      return '';
    }

    // Return the embed URL with additional parameters for better UX
    return `https://www.youtube.com/embed/${videoId}?autoplay=0&rel=0&showinfo=0&modestbranding=1`;
  }

  async fetchMemberBadges() {
    if (this.loadingMemberBadges()) {
      return;
    }

    const members = this.project()?.members;
    if (!members || members.length === 0) return;

    this.loadingMemberBadges.set(true);
    try {
      const ndk = await this.relay.ensureConnected();

      const filter = {
        kinds: [30008],
        authors: members,
        // '#d': ['profile_badges'],
        // limit: 50,
      };

      console.log('Fetching member badges with filter:', filter);

      const events = await ndk.fetchEvents(filter);
      const badgeMap = new Map<string, boolean>();

      console.log('Fetched member badge events:', events);

      for (const event of events) {
        const hasAngorBadge = this.checkForAngorProjectMemberBadge(event);
        badgeMap.set(event.pubkey, hasAngorBadge);
      }

      // Ensure all members are in the map (even those without badges)
      members.forEach(member => {
        if (!badgeMap.has(member)) {
          badgeMap.set(member, false);
        }
      });

      this.memberBadges.set(badgeMap);
    } catch (error) {
      console.error('Error fetching member badges:', error);
    } finally {
      this.loadingMemberBadges.set(false);
    }
  }

  private checkForAngorProjectMemberBadge(event: NDKEvent): boolean {
    if (!event.tags) return false;

    const projectPubkey = this.user?.pubkey;
    
    if (!projectPubkey) {
      return false;
    }

    return event.tags.some(tag => {
      return tag[0] === 'a' &&
        tag[1] &&
        tag[1].includes('angor-project-member') &&
        tag[1].includes(projectPubkey);
    });
  }  
  isMemberVerified(pubkey: string): boolean {
    return this.memberBadges().get(pubkey) || false;
  }

  openShareModal(): void {
    this.showShareModal.set(true);
  }
  
  closeShareModal(): void {
    this.showShareModal.set(false);
  }

  onBannerLoad(): void {
    this.bannerLoaded.set(true);
  }

  onProfileLoad(): void {
    this.profileLoaded.set(true);
  }

  handleBannerError(): void {
    this.failedBannerImage.set(true);
    this.bannerLoaded.set(true);
  }

  handleProfileError(): void {
    this.failedProfileImage.set(true);
    this.profileLoaded.set(true);
  }

  shouldShowBannerImage(): boolean {
    return !!this.project()?.metadata?.banner && !this.failedBannerImage();
  }

  shouldShowProfileImage(): boolean {
    return !!this.project()?.metadata?.['picture'] && !this.failedProfileImage();
  }

  getRandomColor(seed: string): string {
    let hash = 0;
    if (!seed) return '#cbdde1';
    for (let i = 0; i < seed.length; i++) {
      hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    }
    const colors = ['#022229', '#086c81', '#b8c9cd'];
    return colors[Math.abs(hash) % colors.length];
  }

  getInitial(name: string | undefined | null): string {
    if (!name || name.trim() === '') return '#';
    return name.trim()[0].toUpperCase();
  }

  getBannerStyle(): string {
    return this.getRandomColor(this.projectId);
  }

  getProjectStatusInfo(): { label: string; type: string; icon: string } | null {
    if (this.isProjectNotStarted()) {
      return { label: 'Upcoming', type: 'upcoming', icon: 'schedule' };
    }
    
    if (this.isProjectSuccessful()) {
      return { label: 'Successfully Funded', type: 'success', icon: 'check_circle' };
    }
    
    if (this.isProjectFailed()) {
      return { label: 'Failed', type: 'failed', icon: 'cancel' };
    }
    
    if (this.isProjectStarted() && !this.isProjectEnded()) {
      return { label: 'Active', type: 'active', icon: 'trending_up' };
    }
    
    return null;
  }

  getProjectTypeInfo(): { label: string; icon: string; colorClass: string } {
    const projectType = this.project()?.details?.projectType;
    switch (projectType) {
      case 1: return { label: 'Fund', icon: 'volunteer_activism', colorClass: 'bg-orange-500/10 border-orange-500/30 text-orange-400' };
      case 2: return { label: 'Subscribe', icon: 'sync', colorClass: 'bg-green-500/10 border-green-500/30 text-green-400' };
      default: return { label: 'Invest', icon: 'savings', colorClass: 'bg-green-500/10 border-green-500/30 text-green-400' };
    }
  }

  /** True for Invest-type projects (projectType 0 / undefined). Used to gate stages + duration. */
  isInvestType(): boolean {
    const t = this.project()?.details?.projectType;
    return t === undefined || t === 0;
  }

  /** True for Fund-type projects (projectType 1). */
  isFundType(): boolean {
    return this.project()?.details?.projectType === 1;
  }

  /** True for Subscription-type projects (projectType 2). */
  isSubscriptionType(): boolean {
    return this.project()?.details?.projectType === 2;
  }

  /** Label for the "target" statistic, keyed off project type. */
  statTargetLabel(): string {
    return this.isFundType() ? 'Goal Amount' : 'Target Amount';
  }

  /** Label for the "raised" statistic, keyed off project type. */
  statRaisedLabel(): string {
    if (this.isSubscriptionType()) return 'Total Subscribed';
    if (this.isFundType()) return 'Total Funded';
    return 'Total Raised';
  }

  /** Label for the "participants" statistic, keyed off project type. */
  statParticipantsLabel(): string {
    if (this.isSubscriptionType()) return 'Total Subscribers';
    if (this.isFundType()) return 'Total Funders';
    return 'Total Investors';
  }

  /** Title shown on the "open" status card. */
  opportunityTitle(): string {
    if (this.isFundType()) return 'Funding Opportunity';
    if (this.isSubscriptionType()) return 'Subscription Opportunity';
    return 'Investment Opportunity';
  }

  /** Primary action button label, keyed off project type. */
  actionButtonText(): string {
    if (this.isFundType()) return 'Fund With Angor Wallet';
    if (this.isSubscriptionType()) return 'Subscribe With Angor Wallet';
    return 'Invest With Angor Wallet';
  }

  /**
   * Builds the per-stage rows for the Stages table/cards (Invest-type only).
   * `amountToRelease` on a stage is a percentage of the target amount.
   */
  getProjectStages(): { number: number; percentage: number; releaseDate: string; daysUntil: number; released: boolean; amount: string }[] {
    const stages = this.project()?.details?.stages;
    if (!stages) return [];
    const now = Date.now();
    return stages.map((stage, i) => {
      const releaseMillis = stage.releaseDate * 1000;
      const daysUntil = Math.max(0, Math.ceil((releaseMillis - now) / (1000 * 60 * 60 * 24)));
      return {
        number: i + 1,
        percentage: stage.amountToRelease,
        releaseDate: this.formatDate(stage.releaseDate),
        daysUntil,
        released: this.isStageCompleted(i),
        amount: this.calculateStageAmount(stage.amountToRelease),
      };
    });
  }

  getSpentPercentage(): number {
    const spent = this.project()?.stats?.amountSpentSoFarByFounder ?? 0;
    const invested = this.project()?.stats?.amountInvested ?? 1;
    return invested > 0 ? Math.min(100, Number(((spent / invested) * 100).toFixed(1))) : 0;
  }

  getPenaltiesPercentage(): number {
    const penalties = this.project()?.stats?.amountInPenalties ?? 0;
    const invested = this.project()?.stats?.amountInvested ?? 1;
    return invested > 0 ? Math.min(100, Number(((penalties / invested) * 100).toFixed(1))) : 0;
  }

  getWebsiteUrl(website: string | undefined): string {
    if (!website) return '#';
    if (website.startsWith('http://') || website.startsWith('https://')) {
      return website;
    }
    return 'https://' + website;
  }

  formatWebsite(website: string | undefined): string {
    if (!website) return '';
    return website.replace(/^(https?:\/\/)?(www\.)?/, '').replace(/\/$/, '');
  }

  /**
   * Returns the sorted list of investments from on-chain data (largest first).
   */
  getSortedInvestments(): InvestmentInfo[] {
    const stats = this.onChainStats();
    if (!stats?.investments) return [];
    return [...stats.investments].sort((a, b) => b.totalAmount - a.totalAmount);
  }

  /**
   * Formats a hex public key for display (truncated).
   */
  formatPubKey(pubkey: string): string {
    if (!pubkey || pubkey.length < 16) return pubkey;
    return pubkey.substring(0, 8) + '...' + pubkey.substring(pubkey.length - 8);
  }

  /**
   * Formats a transaction ID for display (truncated).
   */
  formatTxId(txId: string): string {
    if (!txId || txId.length < 16) return txId;
    return txId.substring(0, 8) + '...' + txId.substring(txId.length - 8);
  }

  /**
   * Gets the explorer URL for a transaction.
   */
  getExplorerTxUrl(txId: string): string {
    const isMainnet = this.networkService.isMain();
    const indexerUrl = this.indexer.getPrimaryIndexerUrl(isMainnet);
    return `${indexerUrl}tx/${txId}`;
  }

  getSocialLink(identity: ExternalIdentity): string {
    const platform = identity.platform.toLowerCase();
    const username = identity.username;
    
    const platformUrls: Record<string, string> = {
      twitter: `https://twitter.com/${username}`,
      github: `https://github.com/${username}`,
      telegram: `https://t.me/${username}`,
      facebook: `https://facebook.com/${username}`,
      instagram: `https://instagram.com/${username}`,
      linkedin: `https://linkedin.com/in/${username}`,
    };
    
    return platformUrls[platform] || identity.proofUrl || '#';
  }

  getSocialIcon(platform: string): string {
    const icons: Record<string, string> = {
      twitter: 'chat',
      github: 'code',
      telegram: 'telegram',
      facebook: 'facebook',
      instagram: 'photo_camera',
      linkedin: 'work',
    };
    
    return icons[platform.toLowerCase()] || 'link';
  }

  formatUsername(username: string): string {
    return username.startsWith('@') ? username : `@${username}`;
  }
}