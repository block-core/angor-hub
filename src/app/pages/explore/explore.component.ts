import { StatPlaceholderComponent } from '../../components/stat-placeholder.component';
import { Component, inject, ElementRef, ViewChild, AfterViewInit, OnDestroy, OnInit, HostListener, signal, computed, effect, untracked, Signal, DOCUMENT } from '@angular/core';
import { RelayService } from '../../services/relay.service';
import { IndexedProject, IndexerService } from '../../services/indexer.service';
import { NetworkService } from '../../services/network.service';
import { BitcoinUtilsService } from '../../services/bitcoin.service';
import { UtilsService } from '../../services/utils.service';
import { resizedImageUrl } from '../../services/image-url';
import { isImageOversized } from '../../services/image-size-guard';
import { TitleService } from '../../services/title.service';
import { MetaService } from '../../services/meta.service';
import { DenyService } from '../../services/deny.service';
import { profileFromEvent } from '@nostr-dev-kit/ndk';
import { RouterLink } from '@angular/router';
import { ExploreStateService } from '../../services/explore-state.service';
import { Router, NavigationEnd } from '@angular/router';
import { BreadcrumbComponent } from '../../components/breadcrumb.component';
import { CommonModule } from '@angular/common';
import { filter, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { Subject, Subscription } from 'rxjs';
import { AgoPipe } from '../../pipes/ago.pipe';
import { formatDate } from '@angular/common';
import { TitleCasePipe } from '@angular/common';

// Constants for configuration values
const SEARCH_DEBOUNCE_MS = 300;
const SKELETON_COUNT = 8; // Number of skeleton cards 
const INTERSECTION_ROOT_MARGIN = '200px'; // Trigger loading 

type SortType = 'default' | 'funding' | 'endDate' | 'investors';
type FilterType = 'all' | 'active' | 'upcoming' | 'completed';

@Component({
  selector: 'app-explore',
  standalone: true,
  imports: [StatPlaceholderComponent, RouterLink, BreadcrumbComponent, CommonModule, AgoPipe, TitleCasePipe],
  templateUrl: './explore.component.html',
  styleUrls: ['./explore.component.css'],
})
export class ExploreComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('scrollTrigger') scrollTrigger!: ElementRef;
  @ViewChild('filterBtn') filterBtn!: ElementRef;
  @ViewChild('sortBtn') sortBtn!: ElementRef;

  private scrollTriggerObserver: IntersectionObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private loadingTimeout: ReturnType<typeof setTimeout> | null = null;
  private exploreState = inject(ExploreStateService);
  private router = inject(Router);
  private relay = inject(RelayService);
  private routerSubscription: Subscription | null = null;
  private isBackNavigation = false;
  private projectStatsObserver: IntersectionObserver | null = null;
  readonly statsErrors = signal(new Set<string>());
  private pendingStats = new Set<string>();
  readonly isLoadingMore = signal(false);
  private loadMoreQueued = false;
  private document = inject(DOCUMENT);

  public indexer = inject(IndexerService);
  public networkService = inject(NetworkService);
  public bitcoin = inject(BitcoinUtilsService);
  private utils = inject(UtilsService);
  private title = inject(TitleService);
  private metaService = inject(MetaService);
  private denyService = inject(DenyService);

  // Expose skeleton count
  readonly SKELETON_COUNT = SKELETON_COUNT;

  searchTerm = signal<string>('');
  activeFilter = signal<FilterType>('all');
  activeSort = signal<SortType>('default');

  // Debounced search
  private searchSubject = new Subject<string>();
  private searchSubscription: Subscription | null = null;

  // Skeleton array for loading state
  skeletonItems = computed(() => Array(SKELETON_COUNT).fill(null));

  // False until the first fetch cycle finishes; keeps skeletons on screen
  // during pre-fetch async work (e.g. deny list reload) so the empty state
  // never flashes before we have actually searched for projects.
  initialLoadComplete = signal<boolean>(false);

  showInitialLoading = computed(() => this.indexer.projects().length === 0
    && !this.indexer.discoveryError()
    && (!this.initialLoadComplete() || this.indexer.loading() || !this.indexer.isComplete()));

  filterOptions: FilterType[] = ['all', 'active', 'upcoming', 'completed'];
  sortOptions: SortType[] = ['default', 'funding', 'endDate', 'investors'];

  
  failedBannerImages = signal<Set<string>>(new Set<string>());
  failedProfileImages = signal<Set<string>>(new Set<string>());
  loadedBannerImages = signal<Set<string>>(new Set<string>());
  loadedProfileImages = signal<Set<string>>(new Set<string>());


  filteredProjects: Signal<IndexedProject[]> = computed(() => {
    const projects = this.indexer.projects();
    const search = this.searchTerm().toLowerCase().trim();
    const filter = this.activeFilter();
    const sort = this.activeSort();


    let filtered = projects.filter(project => {
 
      if (search) {
        const name = (project.metadata?.['name'] || '').toLowerCase();
        const about = (project.metadata?.['about'] || '').toLowerCase();
        const identifier = project.projectIdentifier.toLowerCase();
        if (!name.includes(search) && !about.includes(search) && !identifier.includes(search)) {
          return false;
        }
      }

    
      if (filter === 'all') {
        return true;
      } else if (filter === 'active') {
        return !this.isProjectNotStarted(project.details?.startDate) && !this.isProjectEnded(project.details?.expiryDate);
      } else if (filter === 'upcoming') {
        return this.isProjectNotStarted(project.details?.startDate);
      } else if (filter === 'completed') {
        return this.isProjectEnded(project.details?.expiryDate);
      }

      return true;
    });


    if (sort === 'default') {
      // Chronological order: newest first by Nostr event creation time
      filtered = [...filtered].sort((a, b) => {
        const timeA = a.details_created_at || 0;
        const timeB = b.details_created_at || 0;
        return timeB - timeA;
      });
    } else if (sort === 'funding') {
      filtered = [...filtered].sort((a, b) => {
        const percentA = this.getFundingPercentage(a);
        const percentB = this.getFundingPercentage(b);
        return percentB - percentA;
      });
    } else if (sort === 'endDate') {
      filtered = [...filtered].sort((a, b) => {
        const dateA = a.details?.expiryDate || 0;
        const dateB = b.details?.expiryDate || 0;
        return dateA - dateB;
      });
    } else if (sort === 'investors') {
      filtered = [...filtered].sort((a, b) => {
        const countA = a.stats?.investorCount || 0;
        const countB = b.stats?.investorCount || 0;
        return countB - countA; 
      });
    }

    return filtered;
  });

  showFilterDropdown = false;
  showSortDropdown = false;
  showMobileFilters = false;

  constructor() {
    // Reload after the user recovers via the global unavailable-indexer popup.
    let lastRecovery = this.indexer.recoveryTick();
    effect(() => {
      const tick = this.indexer.recoveryTick();
      if (tick === lastRecovery) return;
      lastRecovery = tick;
      untracked(() => { void this.retryLoadProjects(); });
    });
    // IntersectionObserver only reports crossings, not completion of a fetch.
    // Recheck after each batch so a visible sentinel cannot strand a short grid.
    effect((onCleanup) => {
      const ready = this.initialLoadComplete() && !this.indexer.loading()
        && !this.indexer.discoveryError() && !this.indexer.isComplete();
      this.filteredProjects();
      if (!ready) return;
      const frame = requestAnimationFrame(() => {
        const target = this.document.querySelector('.scroll-trigger');
        if (target && target.getBoundingClientRect().top <= window.innerHeight + 200) {
          void this.loadMore();
        }
      });
      onCleanup(() => cancelAnimationFrame(frame));
    });

    // Set up debounced search
    this.searchSubscription = this.searchSubject.pipe(
      debounceTime(SEARCH_DEBOUNCE_MS),
      distinctUntilChanged()
    ).subscribe((term) => {
      this.searchTerm.set(term);

      // Auto-trigger project lookup when a project ID is pasted/typed
      if (term.trim().startsWith('angor1')) {
        this.lookupProjectById(term.trim());
      }
    });


    this.relay.projectUpdates.subscribe((event) => {
      const update = JSON.parse(event.content);
      const id = update.projectIdentifier;
      const project = this.indexer.projects().find((p) => p.projectIdentifier === id);

      if (project) {
        if (!project.details || event.created_at! > project.details_created_at!) {
          project.details = update;
          project.details_created_at = event.created_at;
        }
      }
    });

    
    this.relay.profileUpdates.subscribe((event) => {
      if (!event) return;
      const update = profileFromEvent(event);
      const id = event.pubkey;
      const project = this.indexer.projects().find((p) => p.details?.nostrPubKey === id);

      if (project) {
        if (!project.metadata || event.created_at! > (project.metadata_created_at || 0)) {
          project.metadata = update;
          project.metadata_created_at = event.created_at;
          project.externalIdentities = this.utils.getExternalIdentities(event);
          project.externalIdentities_created_at = event.created_at;
        }
      }
    });

    
    this.routerSubscription = this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
      if (this.exploreState.hasState) {
        if (this.isBackNavigation) {
          requestAnimationFrame(() => {
            window.scrollTo({ top: this.exploreState.lastScrollPosition, behavior: 'instant' });
          });
        } else {
          setTimeout(() => {
            window.scrollTo({ top: this.exploreState.lastScrollPosition, behavior: 'instant' });
          }, 100);
        }
        this.isBackNavigation = false;
      }
    });

    window.addEventListener('popstate', () => {
      this.isBackNavigation = true;
    });
  }

  formatDate(unixTimestamp: number | undefined): string {
    if (!unixTimestamp) return 'N/A';
    return formatDate(unixTimestamp * 1000, 'mediumDate', 'en-US');
  }

  favorites: string[] = [];
  async loadMoreProjects() {
    await this.loadMore();
  }

  trackByProjectIdentifier(index: number, project: IndexedProject): string {
    return project.projectIdentifier;
  }

  trackByIndex(index: number): number {
    return index;
  }

  async ngOnInit() {
    this.title.setTitle('Explore');
    this.metaService.updateMetaTags({
      title: 'Explore Projects - Angor',
      description: 'Discover Bitcoin projects on Angor.',
      image: 'https://angor.io/assets/angor-hub-social.png',
      url: 'https://angor.io/explore'
    });
    this.favorites = JSON.parse(localStorage.getItem('angor-hub-favorites') || '[]');
    this.setupProjectStatsObserver();

    try {
      // Force reload deny list to ensure it's fresh from Nostr
      await this.denyService.reloadDenyList();

      if (this.exploreState.hasState && this.indexer.projects().length > 0) {
        console.log(`[Angor Debug] ExploreComponent.ngOnInit: hasState=${this.exploreState.hasState}, projects.length=${this.indexer.projects().length} → restoring cached state, offset=${this.exploreState.offset}`);
        this.indexer.restoreOffset(this.exploreState.offset);
        this.observeProjectCards();

        // Still fetch latest data so newly created projects appear
        await this.indexer.fetchLatestProjects();
      } else {
        console.log(`[Angor Debug] ExploreComponent.ngOnInit: hasState=${this.exploreState.hasState}, projects.length=${this.indexer.projects().length} → fresh fetch`);
        this.exploreState.clearState();

        // Load cached projects from localStorage for instant display
        const hasCached = this.indexer.loadCachedProjects();
        if (hasCached) {
          this.observeProjectCards();
        }

        // Always fetch fresh data from newest (will deduplicate against cached projects)
        await this.indexer.fetchLatestProjects();
        this.observeProjectCards();
      }
    } finally {
      this.initialLoadComplete.set(true);
    }
  }

  @HostListener('window:scroll')
  onScroll() {
    if (this.loadingTimeout) clearTimeout(this.loadingTimeout);
    this.loadingTimeout = setTimeout(() => {
      const scrollPosition = Math.max(window.pageYOffset, document.documentElement.scrollTop, document.body.scrollTop);
      this.exploreState.saveState(scrollPosition, this.indexer.getCurrentOffset());
    }, 50);
  }


  ngAfterViewInit() {
    // Try to set up the intersection observer immediately if the element exists.
    // Also watch for DOM mutations in case it appears later (conditional rendering).
    this.setupIntersectionObserver();
    this.watchForScrollTrigger();
    this.observeProjectCards();
  }

  ngOnDestroy() {
    if (this.scrollTriggerObserver) this.scrollTriggerObserver.disconnect();
    if (this.mutationObserver) this.mutationObserver.disconnect();
    if (this.projectStatsObserver) this.projectStatsObserver.disconnect();

    if (this.loadingTimeout) clearTimeout(this.loadingTimeout);

    if (this.routerSubscription) this.routerSubscription.unsubscribe();
    if (this.searchSubscription) this.searchSubscription.unsubscribe();
    if (this.indexer.projects().length === 0) this.exploreState.clearState();

    this.document.removeEventListener('click', this.closeFilterDropdown);
    this.document.removeEventListener('click', this.closeSortDropdown);

    this.isLoadingMore.set(false);
    this.loadMoreQueued = false;
  }

  private watchForScrollTrigger() {
    if (this.mutationObserver) this.mutationObserver.disconnect();
    this.mutationObserver = new MutationObserver(() => {
      // Try Angular ViewChild first, fall back to DOM query
      const element = this.scrollTrigger?.nativeElement
        ?? document.querySelector('.scroll-trigger');
      if (element) {
        this.mutationObserver?.disconnect();
        this.setupIntersectionObserver(element);
      }
    });
    this.mutationObserver.observe(document.body, { childList: true, subtree: true });
  }

  private setupIntersectionObserver(element?: Element) {
    // Resolve the target element: explicit param > ViewChild > DOM query
    const target = element
      ?? this.scrollTrigger?.nativeElement
      ?? document.querySelector('.scroll-trigger');
    if (!target) {
      return;
    }

    const options: IntersectionObserverInit = {
      root: null,
      rootMargin: INTERSECTION_ROOT_MARGIN,
      threshold: 0.1
    };

    if (this.scrollTriggerObserver) this.scrollTriggerObserver.disconnect();

    this.scrollTriggerObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && !this.indexer.loading() && !this.indexer.isComplete()) {
          this.loadMore();
        }
      });
    }, options);

    this.scrollTriggerObserver.observe(target);
  }

  private setupProjectStatsObserver() {
    this.projectStatsObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const projectId = entry.target.getAttribute('data-project-id');
            if (projectId) {
              const project = this.indexer.projects().find(p => p.projectIdentifier === projectId);
              if (project && !project.stats) {
                this.loadProjectStats(project);
              }
            }
          }
        });
      },
      { threshold: 0.1 }
    );
  }

  isFavorite(projectId: string) {
    return this.favorites.includes(projectId);
  }

  private observeProjectCards(): void {
    setTimeout(() => {
      document.querySelectorAll('.project-card').forEach((card) => {
        if (!this.projectStatsObserver) return;
        if (!card.getAttribute('data-observed')) {
          this.projectStatsObserver.observe(card);
          card.setAttribute('data-observed', 'true');
        }
      });
    }, 100);
  }

  private async loadProjectStats(project: IndexedProject): Promise<void> {
    const id = project.projectIdentifier;
    if (this.pendingStats.has(id)) return;
    this.pendingStats.add(id);
    try {
      const stats = await this.indexer.fetchProjectStats(id);
      if (!stats) throw new Error('Investment values unavailable');
      this.indexer.setProjectStats(id, stats);
      this.statsErrors.update(errors => {
        const next = new Set(errors);
        next.delete(id);
        return next;
      });
    } catch (error) {
      this.statsErrors.update(errors => new Set(errors).add(id));
      console.error('Error loading project stats:', error);
    } finally {
      this.pendingStats.delete(id);
    }
  }

  getFundingPercentage(project: any): number {
    if (!project.stats || 
        project.stats.amountInvested === undefined || 
        !project.details || 
        project.details.targetAmount === undefined || 
        project.details.targetAmount === 0) {
      return 0;
    }
    
    const invested = Number(project.stats.amountInvested);
    const target = Number(project.details.targetAmount);
    
    if (isNaN(invested) || isNaN(target) || target === 0) return 0;
    
    const percentage = (invested / target) * 100;
    if (percentage > 0 && percentage < 0.1) return 0.1;
    return Math.min(Math.round(percentage * 10) / 10, 999.9);
  }

  isProjectNotStarted(date: number | undefined): boolean {
    if (!date) return true;
    return Date.now() < date * 1000;
  }

  isProjectEnded(date: number | undefined): boolean {
    if (!date) return false;
    return Date.now() > date * 1000;
  }

  isProjectSuccessfullyFunded(project: any): boolean {
    const amountInvested = project.stats?.amountInvested ?? 0;
    const targetAmount = project.details?.targetAmount ?? 0;
    if (targetAmount === 0) return false;
    return amountInvested >= targetAmount;
  } 
  
  getRemainingTimeText(endDate: number | undefined): string {
    if (!endDate) return 'period not specified';
    
    const now = Date.now();
    const endMillis = endDate * 1000;
    const diffMillis = endMillis - now;
    
    if (diffMillis <= 0) {
      return 'period has ended';
    }
    
    const diffDays = Math.ceil(diffMillis / (1000 * 60 * 60 * 24));
    
    if (diffDays === 0) {
      return 'ends today';
    } else if (diffDays === 1) {
      return 'ends in 1 day';
    } else {
      return `ends in ${diffDays} days`;
    }
  }

  getProjectStatus(project: any): { status: string; color: string; icon: string; class: string } {
    const startDate = project.details?.startDate;
    const expiryDate = project.details?.expiryDate;
    if (!startDate) return { status: 'Upcoming', color: 'text-blue-500', icon: 'schedule', class: 'upcoming' };
    if (this.isProjectNotStarted(startDate)) return { status: 'Upcoming', color: 'text-blue-500', icon: 'schedule', class: 'upcoming' };
    if (this.isProjectSuccessfullyFunded(project)) return { status: 'Funded', color: 'text-green-500', icon: 'check_circle', class: 'funded' };
    if (this.isProjectEnded(expiryDate)) return { status: 'Failed', color: 'text-red-500', icon: 'cancel', class: 'failed' };
    return { status: 'Active', color: 'text-yellow-500', icon: 'trending_up', class: 'active' };
  }

  getProjectTypeInfo(project: any): { label: string; icon: string; colorClass: string } {
    const projectType = project.details?.projectType;
    switch (projectType) {
      case 1: return { label: 'Fund', icon: 'volunteer_activism', colorClass: 'bg-orange-500/20 border-orange-500/30 text-orange-400' };
      case 2: return { label: 'Subscribe', icon: 'sync', colorClass: 'bg-green-500/20 border-green-500/30 text-green-400' };
      default: return { label: 'Invest', icon: 'savings', colorClass: 'bg-green-500/20 border-green-500/30 text-green-400' };
    }
  }

  async loadMore(): Promise<void> {
    if (this.isLoadingMore()) {
      this.loadMoreQueued = true;
      return;
    }
    if (!this.indexer.loading() && !this.indexer.discoveryError() && !this.indexer.isComplete()) {
      try {
        this.isLoadingMore.set(true);
        await this.indexer.loadMore();
        this.observeProjectCards();
      } finally {
        this.isLoadingMore.set(false);
        if (this.loadMoreQueued) {
          this.loadMoreQueued = false;
          this.loadMore();
        }
      }
    }
  }

  async retryLoadProjects(): Promise<void> {
    this.indexer.discoveryError.set(null);
    await this.indexer.fetchProjects();
    this.observeProjectCards();
  }

  setFilter(filter: FilterType): void {
    this.activeFilter.set(filter);
    this.showFilterDropdown = false;
  }

  setSort(sort: SortType): void {
    this.activeSort.set(sort);
    this.showSortDropdown = false;
  }

  resetFilters(): void {
    this.searchTerm.set('');
    this.activeFilter.set('all');
    this.activeSort.set('default');
    this.showFilterDropdown = false;
    this.showSortDropdown = false;
    this.showMobileFilters = false;
  }

  toggleFilterDropdown(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.showSortDropdown = false;
    this.showFilterDropdown = !this.showFilterDropdown;
    if (this.showFilterDropdown) {
      setTimeout(() => this.document.addEventListener('click', this.closeFilterDropdown), 10);
    } else {
      this.document.removeEventListener('click', this.closeFilterDropdown);
    }
  }

  toggleSortDropdown(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.showFilterDropdown = false;
    this.showSortDropdown = !this.showSortDropdown;
    if (this.showSortDropdown) {
      setTimeout(() => this.document.addEventListener('click', this.closeSortDropdown), 10);
    } else {
      this.document.removeEventListener('click', this.closeSortDropdown);
    }
  }

  closeFilterDropdown = () => {
    this.showFilterDropdown = false;
    this.document.removeEventListener('click', this.closeFilterDropdown);
  };

  closeSortDropdown = () => {
    this.showSortDropdown = false;
    this.document.removeEventListener('click', this.closeSortDropdown);
  };

  toggleMobileFilters(): void {
    this.showMobileFilters = !this.showMobileFilters;
  }

  onClickOutside(dropdownType: 'filter' | 'sort'): void {
    if (dropdownType === 'filter') this.showFilterDropdown = false;
    else this.showSortDropdown = false;
  }

  searchError = signal<string>('');
  isSearchingProject = signal<boolean>(false);

  onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchSubject.next(input.value);
    this.searchError.set('');
  }

  async onSearchSubmit(event: Event): Promise<void> {
    event.preventDefault();
    const term = this.searchTerm().trim();
    if (!term) return;

    if (!term.startsWith('angor1')) {
      return;
    }

    await this.lookupProjectById(term);
  }

  private async lookupProjectById(term: string): Promise<void> {
    if (this.isSearchingProject()) return;

    this.searchError.set('');
    this.isSearchingProject.set(true);

    try {
      // First check if we already have it loaded
      const project = this.indexer.getProject(term);
      if (project) {
        this.router.navigate(['/project', term]);
        return;
      }

      // Fetch from blockchain
      const fetched = await this.indexer.fetchProject(term);
      if (fetched) {
        this.router.navigate(['/project', term]);
      } else {
        this.searchError.set('Project not found. Please check the project ID and try again.');
      }
    } catch (error) {
      console.error('Error searching for project:', error);
      this.searchError.set('Failed to look up project. Please try again.');
    } finally {
      this.isSearchingProject.set(false);
    }
  }

  clearSearch(): void {
    this.searchTerm.set('');
    this.searchSubject.next('');
    this.searchError.set('');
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

  getBannerStyle(project: IndexedProject): string {
    return this.getRandomColor(project.projectIdentifier);
  }

  /** Per-URL result of the 1 MB size check (see image-size-guard.ts). */
  private imageSizeStatus = signal<Map<string, 'ok' | 'oversized'>>(new Map());
  private imageChecksStarted = new Set<string>();

  /**
   * Card images, optionally via the configured resizer (see image-url.ts).
   * Images over 1 MB are never downloaded: the src is withheld until the host
   * reports the size, and stays unset for oversized files (placeholder shown).
   * A configured resizer already guarantees small output, so it skips the check.
   */
  cardImage(url: string | undefined | null, width: number): string | undefined {
    const src = resizedImageUrl(url, width);
    if (!src || src !== url) return src;
    const status = this.imageSizeStatus().get(src);
    if (!status) {
      this.checkImageSize(src);
      return undefined;
    }
    return status === 'ok' ? src : undefined;
  }

  isImageOversized(url: string | undefined | null): boolean {
    return !!url && this.imageSizeStatus().get(url) === 'oversized';
  }

  private checkImageSize(url: string): void {
    if (this.imageChecksStarted.has(url)) return;
    this.imageChecksStarted.add(url);
    void isImageOversized(url).then((oversized) => {
      this.imageSizeStatus.update((map) => new Map(map).set(url, oversized ? 'oversized' : 'ok'));
    });
  }

  handleBannerError(projectId: string): void {
    const failedImages = this.failedBannerImages();
    failedImages.add(projectId);
    this.failedBannerImages.set(new Set(failedImages));
  }

  handleProfileError(projectId: string): void {
    const failedImages = this.failedProfileImages();
    failedImages.add(projectId);
    this.failedProfileImages.set(new Set(failedImages));
  }

  hasBannerFailed(projectId: string): boolean {
    return this.failedBannerImages().has(projectId);
  }

  hasProfileFailed(projectId: string): boolean {
    return this.failedProfileImages().has(projectId);
  }

  shouldShowBannerImage(project: any): boolean {
    return !!project.metadata?.['banner'] && !this.hasBannerFailed(project.projectIdentifier)
      && !this.isImageOversized(project.metadata?.['banner']);
  }

  shouldShowProfileImage(project: any): boolean {
    return !!project.metadata?.['picture'] && !this.hasProfileFailed(project.projectIdentifier)
      && !this.isImageOversized(project.metadata?.['picture']);
  }

  onBannerImageLoad(projectId: string): void {
    const loadedImages = this.loadedBannerImages();
    loadedImages.add(projectId);
    this.loadedBannerImages.set(new Set(loadedImages));
  }

  onProfileImageLoad(projectId: string): void {
    const loadedImages = this.loadedProfileImages();
    loadedImages.add(projectId);
    this.loadedProfileImages.set(new Set(loadedImages));
  }

  isBannerImageLoaded(projectId: string): boolean {
    return this.loadedBannerImages().has(projectId);
  }

  isProfileImageLoaded(projectId: string): boolean {
    return this.loadedProfileImages().has(projectId);
  }
}
