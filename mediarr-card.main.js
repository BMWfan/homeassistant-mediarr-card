import { MediaLibraryView, CompactMediaView, matchMediaLink, mediaEntriesForCard } from './media-library.js';
import { CinemaLibraryView } from './cinema-library.js';
import { cinemaStyles } from './cinema-styles.js';
// main-card.js
import { PlexSection } from './plex-section.js?v=20260406-01';
import { JellyfinSection } from './jellyfin-section.js?v=20260406-01';
import { SonarrSection } from './sonarr-section.js?v=20260406-01';
import { RadarrSection } from './radarr-section.js?v=20260406-01';
import { SeerSection } from './seer-section.js?v=20260406-01';
import { TMDBSection } from './tmdb-section.js?v=20260406-01';
import { TraktSection } from './trakt-section.js?v=20260406-01';
import { Sonarr2Section } from './sonarr2-section.js?v=20260406-01';
import { Radarr2Section } from './radarr2-section.js?v=20260406-01';
import { ImmaculaterrSection } from './immaculaterr-section.js?v=20260406-01';
import { styles } from './styles.js?v=20260406-01';

const SECTION_ORDER = [
  'plex',
  'jellyfin',
  'sonarr',
  'sonarr2',
  'radarr',
  'radarr2',
  'seer',
  'tmdb',
  'trakt',
  'immaculaterr'
];

const SECTION_ENTITY_KEYS = {
  plex: ['plex_entity'],
  jellyfin: ['jellyfin_entity'],
  sonarr: ['sonarr_entity'],
  sonarr2: ['sonarr2_entity'],
  radarr: ['radarr_entity'],
  radarr2: ['radarr2_entity'],
  seer: [
    'seer_entity',
    'seer_trending_entity',
    'seer_discover_entity',
    'seer_popular_movies_entity',
    'seer_popular_tv_entity'
  ],
  tmdb: [
    'tmdb_entity',
    'tmdb_airing_today_entity',
    'tmdb_now_playing_entity',
    'tmdb_on_air_entity',
    'tmdb_upcoming_entity',
    'tmdb_popular_movies_entity',
    'tmdb_popular_tv_entity'
  ],
  trakt: ['trakt_entity'],
  immaculaterr: ['immaculaterr_movies_entity', 'immaculaterr_tv_entity']
};

function hasSectionEntities(config, sectionKey) {
  const entityKeys = SECTION_ENTITY_KEYS[sectionKey] || [];
  return entityKeys.some((entityKey) => {
    const value = config?.[entityKey];
    return typeof value === 'string' ? value.trim().length > 0 : Boolean(value);
  });
}

function deriveVisibleSections(config) {
  const explicit = Array.isArray(config?.visible_sections)
    ? config.visible_sections.filter((sectionKey) => SECTION_ORDER.includes(sectionKey))
    : [];

  if (explicit.length > 0) {
    return explicit;
  }

  return SECTION_ORDER.filter((sectionKey) => hasSectionEntities(config, sectionKey));
}


const MEDIARR_BUILD = '0.6.0-dev.40';
console.log(`[mediarr-card] build ${MEDIARR_BUILD} loaded`);

class MediarrCard extends HTMLElement {
  constructor() {
    super();
    this.selectedType = null;
    this.selectedIndex = 0;
    this.collapsedSections = new Set();
    this.progressInterval = null;
  
    this.sections = {
      plex: new PlexSection(),
      jellyfin: new JellyfinSection(),
      sonarr: new SonarrSection(),
      sonarr2: new Sonarr2Section(),
      radarr: new RadarrSection(),
      radarr2: new Radarr2Section(),
      seer: new SeerSection(),
      tmdb: new TMDBSection(),
      trakt: new TraktSection(),
      immaculaterr: new ImmaculaterrSection()
    };
  }

  _mediaLabel(de, en) {
    return (this._hass?.language || 'en').toLowerCase().startsWith('de') ? de : en;
  }

  _openMediaOverlay(selection = {}) {
    if (this._overlay || document.querySelector('mediarr-overlay-host')) return;
    const host = document.createElement('mediarr-overlay-host');
    const root = host.attachShadow({ mode: 'open' });
    const theme = getComputedStyle(this);
    for (const name of ['--primary-color', '--primary-text-color', '--secondary-text-color', '--card-background-color', '--divider-color', '--primary-background-color']) {
      host.style.setProperty(name, theme.getPropertyValue(name));
    }
    const style = document.createElement('style');
    style.textContent = styles + cinemaStyles;
    const dialog = document.createElement('dialog');
    dialog.className = 'mediarr-overlay-dialog';
    dialog.setAttribute('aria-label', 'Mediarr');
    const header = document.createElement('header');
    header.className = 'mediarr-overlay-header';
    const close = document.createElement('button');
    close.className = 'mediarr-overlay-close';
    close.type = 'button';
    close.textContent = this._mediaLabel('← Zurück', '← Back');
    const title = document.createElement('strong');
    title.textContent = 'Mediarr';
    header.append(close, title);
    const content = document.createElement('div');
    content.className = 'mediarr-overlay-content';
    const expanded = document.createElement('mediarr-card');
    expanded._isExpandedView = true;
    expanded._initialLibrarySelection = selection;
    expanded._pendingLibraryRequests = this._pendingLibraryRequests ||= new Set();
    expanded._catalogRequests = this._catalogRequests ||= new Map();
    expanded._fullLibraryState = this._fullLibraryState ||= {groups:null,loaded:false};
    expanded._mediaMetadataCache = this._mediaMetadataCache ||= new Map();
    expanded._backdropImages = this._backdropImages ||= new Map();
    expanded._backdropSelection = this._backdropSelection ||= {groups:new Map(), urls:new Set(), queue:[], active:0};
    expanded._mediaBackdropCache = this._mediaBackdropCache ||= new Map();
    expanded._metadataBackendState = this._metadataBackendState ||= {unsupported:false};
    expanded.setConfig({ ...this.config });
    content.append(expanded);
    dialog.append(header, content);
    root.append(style, dialog);
    document.body.append(host);
    this._overlay = { host, dialog, expanded };
    expanded.hass = this._hass;

    // A same-URL history entry lets browser/Android Back close the overlay.
    const id = globalThis.crypto?.randomUUID?.() || String(Date.now());
    this._overlay.id = id;
    this._overlay.previousState = history.state;
    this._overlay.overflow = document.documentElement.style.overflow;
    history.pushState({ ...history.state, mediarrOverlay: id }, '', location.href);
    this._overlayPopHandler = () => {
      if (history.state?.mediarrOverlay !== id) this._closeMediaOverlay();
    };
    window.addEventListener('popstate', this._overlayPopHandler);
    const requestClose = () => {
      if (history.state?.mediarrOverlay === id) history.back();
      else this._closeMediaOverlay();
    };
    close.onclick = requestClose;
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      const cancel = expanded.querySelector('.mediarr-modal-overlay .mediarr-btn-cancel');
      const clients = expanded.querySelector('.client-modal:not(.hidden)');
      if (expanded._libraryView?.trailerWindow) expanded._libraryView.closeTrailer();
      else if (cancel) cancel.click();
      else if (clients) clients.classList.add('hidden');
      else requestClose();
    });
    dialog.addEventListener('close', () => {
      if (this._overlay) requestClose();
    });
    document.documentElement.style.overflow = 'hidden';
    dialog.showModal();
    close.focus({ preventScroll: true });
  }

  _closeMediaOverlay() {
    const overlay = this._overlay;
    if (!overlay) return;
    this._overlay = null;
    window.removeEventListener('popstate', this._overlayPopHandler);
    if (history.state?.mediarrOverlay === overlay.id) {
      history.replaceState(overlay.previousState, '', location.href);
    }
    document.documentElement.style.overflow = overlay.overflow;
    overlay.expanded._libraryView?.destroy();
    overlay.dialog.close();
    overlay.host.remove();
    this._compactView?.refresh();
    if (this.isConnected) {
      const opener = this._overlayOpener?.isConnected ? this._overlayOpener : this.querySelector('.mediarr-open-button');
      opener?.focus({preventScroll:true});
    }
    this._overlayOpener = null;
  }

  connectedCallback() {
    if (this._isExpandedView) return;
    this._queueLink ||= () => {
      if (this._linkPending || !location.search) return;
      this._linkPending = true;
      queueMicrotask(() => {
        this._linkPending = false;
        this._followMediaLink();
      });
    };
    window.addEventListener('popstate', this._queueLink);
    window.addEventListener('location-changed', this._queueLink);
    this._queueLink();
  }

  _followMediaLink() {
    if (!this.isConnected || !this._hass || !this.content || this._isExpandedView) return;
    const url = new URL(location.href);
    if (!url.searchParams.has('mediarr_id') && !url.searchParams.has('tmdb_id')) return;
    if (!this._overlay && document.querySelector('mediarr-overlay-host')) return;
    const view = this._overlay?.expanded._libraryView || this._libraryView;
    const match = matchMediaLink(view?.entries || mediaEntriesForCard(this), url.searchParams);
    if (!match) return;
    const {entry,fields} = match;
    // Consume synchronously before adding an overlay history entry or another card can react.
    fields.forEach(field => url.searchParams.delete(field));
    history.replaceState(history.state, '', url);
    if (!view) {
      this._openMediaOverlay({category:entry.watched && entry.stage === 'ready' ? 'library' : entry.stage,selectedKey:entry.key});
    } else if (view.openDetails) {
      view.openDetails(entry.key);
    } else {
      view.input.value = '';
      view.category = entry.stage;
      view.collectionFocusKey = view.selectedKey = entry.key;
      view.render();
    }
  }

  disconnectedCallback() {
    window.removeEventListener('popstate', this._queueLink);
    window.removeEventListener('location-changed', this._queueLink);
    // Lovelace can temporarily move a card while reflowing the dashboard.
    queueMicrotask(() => {
      if (this.isConnected) return;
      this._closeMediaOverlay();
      this._libraryView?.destroy();
      clearInterval(this.progressInterval);
    });
  }

  _arrangeExpandedView() {
    this.classList.add('mediarr-expanded');
    this.classList.toggle('mediarr-page', !this._isExpandedView);
    this._libraryView = this.config.library_layout === 'classic' ? new MediaLibraryView(this) : new CinemaLibraryView(this);
    this._libraryView.mount();
  }

  _filterMediaResults() {
    this._libraryView?.refresh();
  }

  async _getPlexClients(plexUrl, plexToken) {
    try {
      const response = await fetch(`${plexUrl}/clients?X-Plex-Token=${encodeURIComponent(plexToken)}`);
      if (!response.ok) throw new Error('Failed to fetch clients');
      
      const text = await response.text();
      const parser = new DOMParser();
      const xml = parser.parseFromString(text, 'text/xml');
      
      return Array.from(xml.querySelectorAll('Server')).map(server => ({
        name: server.getAttribute('name'),
        product: server.getAttribute('product'),
        version: server.getAttribute('version'),
        clientId: server.getAttribute('machineIdentifier')
      }));
    } catch (error) {
      console.error('Error fetching Plex clients:', error);
      return [];
    }
  }

  async _showClientSelector(mediaItem) {
    const plexUrl = this._formattedPlexUrl || this.config.plex_url;
    const plexToken = this.config.plex_token;
    
    if (!plexUrl || !plexToken) {
      console.error('Plex URL or token not available');
      return;
    }
    
    const clients = await this._getPlexClients(plexUrl, plexToken);
    const modal = this.querySelector('.client-modal');
    const clientList = this.querySelector('.client-list');
    
    if (clients.length === 0) {
      clientList.innerHTML = `
        <div style="padding: 16px; text-align: center;">
          <div style="opacity: 0.7; margin-bottom: 12px;">No Available Clients</div>
          <div style="font-size: 0.85em; color: var(--secondary-text-color);">
            Make sure your Plex clients are online and connected.
          </div>
        </div>
      `;
    } else {
      clientList.innerHTML = clients.map(client => `
        <div class="client-item" data-client-id="${this._escapeClientHtml(client.clientId)}">
          <ha-icon class="client-item-icon" icon="${this._getClientIcon(client.product)}"></ha-icon>
          <div class="client-item-info">
            <div class="client-item-name">${this._escapeClientHtml(client.name)}</div>
            <div class="client-item-details">${this._escapeClientHtml(client.product)} ${this._escapeClientHtml(client.version)}</div>
          </div>
        </div>
      `).join('');
      
      this.querySelectorAll('.client-item').forEach(item => {
        item.onclick = async () => {
          const clientId = item.dataset.clientId;
          const success = await this._playOnPlexClient(plexUrl, plexToken, clientId, mediaItem.key);
          if (success) {
            modal.classList.add('hidden');
          }
        };
      });
    }
    
    modal.classList.remove('hidden');
  }

  _escapeClientHtml(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&#39;');
  }

  _getClientIcon(product) {
    const productMap = {
      'Plex for Android (TV)': 'mdi:android-tv',
      'Plex for Android': 'mdi:android',
      'Plex for iOS': 'mdi:apple',
      'Plex Web': 'mdi:web',
      'Plex HTPC': 'mdi:monitor',
      'Plex Media Player': 'mdi:play-circle',
      'Plex for Samsung': 'mdi:television',
      'Plex for LG': 'mdi:television',
      'Plex for Xbox': 'mdi:xbox',
      'Plex for PlayStation': 'mdi:playstation'
    };
    return productMap[product] || 'mdi:play-network';
  }

  _toggleSection(sectionKey) {
    const section = this.querySelector(`[data-section="${sectionKey}"]`);
    if (!section) return;

    const content = section.querySelector('.section-content');
    const icon = section.querySelector('.section-toggle-icon');
    
    if (this.collapsedSections.has(sectionKey)) {
      this.collapsedSections.delete(sectionKey);
      content.classList.remove('collapsed');
      icon.style.transform = 'rotate(0deg)';
    } else {
      this.collapsedSections.add(sectionKey);
      content.classList.add('collapsed');
      icon.style.transform = 'rotate(-90deg)';
    }
  }

  _updateNowPlaying(entity) {
    if (!entity || entity.state === 'unavailable' || entity.state === 'idle' || entity.state === 'off') {
      this.nowPlaying.classList.add('hidden');
      return;
    }

    this.nowPlaying.classList.remove('hidden');
    this.nowPlayingTitle.textContent = entity.attributes.media_title || '';
    this.nowPlayingSubtitle.textContent = entity.attributes.media_series_title || '';
    
    if (Number.isFinite(Number(entity.attributes.media_position)) && Number(entity.attributes.media_duration) > 0) {
      const progress = (entity.attributes.media_position / entity.attributes.media_duration) * 100;
      this.progressBar.style.width = `${Math.max(0, Math.min(100, progress))}%`;
    }
    
    else { this.progressBar.style.width = '0%'; }

    if (entity.attributes.entity_picture) {
      this.querySelector('.now-playing-background').style.backgroundImage = 
        `url('${entity.attributes.entity_picture}')`;
    }
  }

  initializeCard(hass) {
    if (!this._isExpandedView && !['legacy','library'].includes(this.config.view)) {
      this._mediaStyles = styles;
      this._compactView = new CompactMediaView(this);
      this._compactView.mount();
      return;
    }
    const preferredSections = deriveVisibleSections(this.config);
    const orderedSections = (this._isExpandedView || this.config.view === 'library') ? [] : preferredSections.filter((sectionKey) =>
      hasSectionEntities(this.config, sectionKey)
    );
  
    this.innerHTML =
      `<ha-card>
        <div class="card-background"></div>
        <div class="card-content">
          <div class="client-modal hidden">
            <div class="client-modal-content">
              <div class="client-modal-header">
                <div class="client-modal-title">Select Client</div>
                <ha-icon class="client-modal-close" icon="mdi:close"></ha-icon>
              </div>
              <div class="client-list"></div>
            </div>
          </div>
         
          <div class="now-playing hidden">
            <div class="now-playing-background"></div>
            <div class="now-playing-content">
              <div class="now-playing-info">
                <div class="now-playing-title"></div>
                <div class="now-playing-subtitle"></div>
              </div>
            </div>
            <div class="progress-bar">
              <div class="progress-bar-fill"></div>
            </div>
          </div>
         
          <div class="media-content">
            <div class="media-background"></div>
            <div class="media-info"></div>
            <div class="play-button hidden">
              <ha-icon class="play-icon" icon="mdi:play-circle-outline"></ha-icon>
            </div>
          </div>
         
          ${orderedSections
            .map(key => {
              const section = this.sections[key];
              // Always just call generateTemplate once, no special handling for tmdb needed
              return section.generateTemplate(this.config, this);
            })
            .join('')}            
             
        </div>
      </ha-card>`;
  
    // Initialize elements
    this.content = this.querySelector('.media-content');
    this.background = this.querySelector('.media-background');
    this.cardBackground = this.querySelector('.card-background');
    this.info = this.querySelector('.media-info');
    this.playButton = this.querySelector('.play-button');
    this.nowPlaying = this.querySelector('.now-playing');
    this.nowPlayingTitle = this.querySelector('.now-playing-title');
    this.nowPlayingSubtitle = this.querySelector('.now-playing-subtitle');
    this.progressBar = this.querySelector('.progress-bar-fill');
   
    // Replace the background setting section with:
    const firstSectionKey = orderedSections[0];
    const section = this.sections[firstSectionKey];
    let initialEntityId = this.config[`${firstSectionKey}_entity`];
    let initialSelectedType = firstSectionKey;

    if (firstSectionKey === 'tmdb') {
      const entityCandidates = [
        ['tmdb_entity', 'tmdb'],
        ['tmdb_airing_today_entity', 'tmdb_airing_today'],
        ['tmdb_now_playing_entity', 'tmdb_now_playing'],
        ['tmdb_on_air_entity', 'tmdb_on_air'],
        ['tmdb_upcoming_entity', 'tmdb_upcoming'],
        ['tmdb_popular_movies_entity', 'tmdb_popular_movies'],
        ['tmdb_popular_tv_entity', 'tmdb_popular_tv']
      ];
      const initialEntity = entityCandidates.find(([entityKey]) => this.config[entityKey] && hass.states[this.config[entityKey]]);
      if (initialEntity) {
        initialEntityId = this.config[initialEntity[0]];
        initialSelectedType = initialEntity[1];
      }
    } else if (firstSectionKey === 'seer') {
      const entityCandidates = [
        ['seer_entity', 'seer'],
        ['seer_trending_entity', 'seer_trending'],
        ['seer_discover_entity', 'seer_discover'],
        ['seer_popular_movies_entity', 'seer_popular_movies'],
        ['seer_popular_tv_entity', 'seer_popular_tv']
      ];
      const initialEntity = entityCandidates.find(([entityKey]) => this.config[entityKey] && hass.states[this.config[entityKey]]);
      if (initialEntity) {
        initialEntityId = this.config[initialEntity[0]];
        initialSelectedType = initialEntity[1];
      }
    } else if (firstSectionKey === 'immaculaterr') {
      const entityCandidates = [
        ['immaculaterr_movies_entity', 'immaculaterr_movies'],
        ['immaculaterr_tv_entity', 'immaculaterr_tv']
      ];
      const initialEntity = entityCandidates.find(([entityKey]) => this.config[entityKey] && hass.states[this.config[entityKey]]);
      if (initialEntity) {
        initialEntityId = this.config[initialEntity[0]];
        initialSelectedType = initialEntity[1];
      }
    }

    if (initialEntityId && hass.states[initialEntityId]) {
      const state = hass.states[initialEntityId];
      if (Array.isArray(state.attributes?.data) && state.attributes.data[0]) {
        const data = state.attributes.data[0];
        
        // Set initial selection
        this.selectedType = initialSelectedType;
        this.selectedIndex = 0;
        
        // Use section's update logic for initial background
        section.updateInfo(this, data, initialSelectedType);
        
        // Force immediate background update
        this._lastBackgroundUpdate = 0;
      }
    }

    
    // Add styles
    const style = document.createElement('style');
    style.textContent = styles + cinemaStyles;
    this.appendChild(style);

    // Initialize click handlers
    this._initializeEventListeners(hass);
    if (this._isExpandedView || this.config.view === 'library') {
      this._arrangeExpandedView();
    } else {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mediarr-open-button';
      button.textContent = this._mediaLabel('Mediarr öffnen ↗', 'Open Mediarr ↗');
      button.setAttribute('aria-haspopup', 'dialog');
      button.onclick = () => this._openMediaOverlay();
      this.querySelector('.card-content').append(button);
    }
  }

  _initializeEventListeners(hass) {
    // Section headers
    this.querySelectorAll('.section-header').forEach(header => {
      header.onclick = () => {
        const sectionKey = header.closest('[data-section]').dataset.section;
        this._toggleSection(sectionKey);
      };
    });

    // Play button
    if (this.playButton) {
      this.playButton.onclick = async (e) => {
        e.stopPropagation();
        if (this.selectedType === 'plex' && this.config.plex_entity) {
          const plexEntity = hass.states[this.config.plex_entity];
          if (plexEntity?.attributes?.data) {
            const mediaItem = plexEntity.attributes.data[this.selectedIndex];
            if (mediaItem?.key) {
              await this._showClientSelector(mediaItem);
            }
          }
        }
      };
    }

    // Modal close
    const modal = this.querySelector('.client-modal');
    const closeButton = this.querySelector('.client-modal-close');
    
    if (closeButton) {
      closeButton.onclick = () => modal.classList.add('hidden');
    }
    
    if (modal) {
      modal.onclick = (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      };
    }
  }

  set hass(hass) {
    this._hass = hass;
    this._queueLink?.();
    if (!this.content) {
      this.initializeCard(hass);
    }

    if (this._compactView) {
      this._compactView.refresh();
      if (this._overlay) this._overlay.expanded.hass = hass;
      return;
    }

    // The unified library owns its rendering. Legacy provider renderers assume
    // legacy-only lists and payload formats and must not run in this view.
    if (this._libraryView) {
      this._libraryView.refresh({hassUpdate:true});
      return;
    }

    if (this.config.media_player_entity) {
      this._updateNowPlaying(hass.states[this.config.media_player_entity]);
    }

    if (!this._renderedEntityStates) this._renderedEntityStates = new Map();
    Object.entries(this.sections).forEach(([key, section]) => {
      const entityKeys = SECTION_ENTITY_KEYS[key] || [`${key}_entity`];
      entityKeys.forEach(entityKey => {
        const entityId = this.config[entityKey];
        if (!entityId) return;
        const entity = hass.states[entityId];
        if (this._renderedEntityStates.get(entityKey) === entity) return;
        this._renderedEntityStates.set(entityKey, entity);
        if (entity && entity.state !== 'unavailable') {
          section.update(this, entity);
        } else {
          // Entity missing or unavailable — find the list element and show unavailable state.
          // Multi-entity sections (tmdb, seer, immaculaterr) use data-list; single-entity use class.
          const subSection = section.sections?.find(s => s.entityKey === entityKey);
          const listEl = subSection
            ? this.querySelector(`[data-list="${subSection.key}"]`)
            : this.querySelector(`.${key}-list`);
          section.renderUnavailable(this, listEl);
        }
      });
    });
    if (this._overlay) this._overlay.expanded.hass = hass;
    if (this._isExpandedView || this.config.view === 'library') this._filterMediaResults();
  }

  setConfig(config) {
    const previousView = this.config?.view;
    const previousLayout = this.config?.library_layout;
    const normalizedVisibleSections = deriveVisibleSections(config);
    const hasEntity = SECTION_ORDER.some((sectionKey) => hasSectionEntities(config, sectionKey));
  
    if (!hasEntity && config.view === 'legacy') {
      throw new Error('Legacy view requires a media entity. Use view: library for the complete Mediarr backend library.');
    }
    
    // Set defaults for the new options
    this._renderedEntityStates?.clear();
    this.config = {
      view: hasEntity ? 'compact' : 'library',
      compact_items: 4,
      library_layout: 'cinema',
      max_items: 10,            // Default max items if not specified
      days_to_check: 60,        // Default days to check if not specified
      radarr_release_types: ['Digital', 'Theaters'], // Default to digital and theatrical, exclude physical
      radarr2_release_types: ['Digital', 'Theaters'],
      ...config,                // This will override defaults with user config
      visible_sections: normalizedVisibleSections
    };
    // Section-specific overrides
    ['plex', 'jellyfin', 'sonarr', 'sonarr2', 'radarr', 'radarr2', 'seer', 'tmdb', 'trakt', 'immaculaterr'].forEach(section => {
      this.config[`${section}_max_items`] = this.config[`${section}_max_items`] || this.config.max_items;
    });
    
    ['sonarr', 'sonarr2', 'radarr', 'radarr2'].forEach(section => {
      this.config[`${section}_days_to_check`] = this.config[`${section}_days_to_check`] || this.config.days_to_check;
    });
    
    if (config.plex_url && !config.plex_url.endsWith('/')) {
      this._formattedPlexUrl = config.plex_url + '/';
    }
    if (config.jellyfin_url && !config.jellyfin_url.endsWith('/')) {
      this._formattedJellyfinUrl = config.jellyfin_url + '/';
    }
    if (this.content && !this._isExpandedView && (previousView !== this.config.view || previousLayout !== this.config.library_layout)) {
      this._closeMediaOverlay();
      this._compactView = null;
      this._libraryView?.destroy();
      this.content = null;
      this._libraryView = null;
      this.classList.remove('mediarr-compact','mediarr-expanded','mediarr-page','mediarr-cinema');
      this.innerHTML = '';
      if (this._hass) this.hass = this._hass;
    }
  }
    
  static getConfigElement() {
    return document.createElement('mediarr-card-editor');
  }

  static getStubConfig() {
    return {
      // Default global values
      max_items: 10,
      days_to_check: 60,
      visible_sections: ['tmdb', 'seer', 'immaculaterr'],
      // Release type filtering
      radarr_release_types: ['Digital', 'Theaters'],
      radarr2_release_types: ['Digital', 'Theaters'], 
      // Section-specific overrides
      tmdb_max_items: 15,
      seer_max_items: 10,
      plex_max_items: 10,
      sonarr_max_items: 10,
      sonarr_days_to_check: 60,
      radarr_max_items: 10,
      radarr_days_to_check: 60,
      
      // Existing config
      tmdb_entity: 'sensor.tmdb_mediarr',
      tmdb_airing_today_entity: 'sensor.tmdb_mediarr_airing_today',
      tmdb_now_playing_entity: 'sensor.tmdb_mediarr_now_playing',
      tmdb_on_air_entity: 'sensor.tmdb_mediarr_on_air',
      tmdb_upcoming_entity: 'sensor.tmdb_mediarr_upcoming',
      plex_entity: 'sensor.plex_mediarr',
      jellyfin_entity: 'sensor.jellyfin_mediarr',
      sonarr_entity: 'sensor.sonarr_mediarr',
      sonarr_label: 'Upcoming Shows',
      sonarr2_entity: 'sensor.sonarr2_mediarr',
      sonarr2_label: 'Sonarr2 Shows',
      radarr_entity: 'sensor.radarr_mediarr',
      radarr_label: 'Upcoming Movies',
      radarr2_entity: 'sensor.radarr2_mediarr',
      radarr2_label: 'Radarr2 Movies',
      seer_entity: 'sensor.seer_mediarr',
      seer_trending_entity: 'sensor.seer_mediarr_trending',
      seer_discover_entity: 'sensor.seer_mediarr_discover',
      seer_popular_movies_entity: 'sensor.seer_mediarr_popular_movies',
      seer_popular_tv_entity: 'sensor.seer_mediarr_popular_tv',
      immaculaterr_movies_entity: 'sensor.immaculaterr_mediarr_movies',
      immaculaterr_tv_entity: 'sensor.immaculaterr_mediarr_tv',
      trakt_entity: 'sensor.trakt_mediarr',
      media_player_entity: '',
      opacity: 0.7,
      blur_radius: 0
    };
  }
}

const EDITOR_SECTION_DEFINITIONS = [
  {
    key: 'tmdb',
    label: 'TMDB',
    fields: [
      { key: 'tmdb_entity', label: 'Trending Sensor' },
      { key: 'tmdb_airing_today_entity', label: 'Airing Today Sensor' },
      { key: 'tmdb_now_playing_entity', label: 'Now Playing Sensor' },
      { key: 'tmdb_on_air_entity', label: 'On Air Sensor' },
      { key: 'tmdb_upcoming_entity', label: 'Upcoming Sensor' },
      { key: 'tmdb_popular_movies_entity', label: 'Popular Movies Sensor' },
      { key: 'tmdb_popular_tv_entity', label: 'Popular TV Sensor' }
    ]
  },
  {
    key: 'seer',
    label: 'Seer',
    fields: [
      { key: 'seer_entity', label: 'Requests Sensor' },
      { key: 'seer_trending_entity', label: 'Trending Sensor' },
      { key: 'seer_discover_entity', label: 'Discover Sensor' },
      { key: 'seer_popular_movies_entity', label: 'Popular Movies Sensor' },
      { key: 'seer_popular_tv_entity', label: 'Popular TV Sensor' }
    ]
  },
  {
    key: 'immaculaterr',
    label: 'Immaculaterr',
    fields: [
      { key: 'immaculaterr_movies_entity', label: 'Movies Sensor' },
      { key: 'immaculaterr_tv_entity', label: 'TV Sensor' }
    ]
  },
  { key: 'plex', label: 'Plex', fields: [{ key: 'plex_entity', label: 'Plex Sensor' }] },
  { key: 'jellyfin', label: 'Jellyfin', fields: [{ key: 'jellyfin_entity', label: 'Jellyfin Sensor' }] },
  { key: 'sonarr', label: 'Sonarr', fields: [{ key: 'sonarr_entity', label: 'Sonarr Sensor' }] },
  { key: 'sonarr2', label: 'Sonarr 2', fields: [{ key: 'sonarr2_entity', label: 'Sonarr 2 Sensor' }] },
  { key: 'radarr', label: 'Radarr', fields: [{ key: 'radarr_entity', label: 'Radarr Sensor' }] },
  { key: 'radarr2', label: 'Radarr 2', fields: [{ key: 'radarr2_entity', label: 'Radarr 2 Sensor' }] },
  { key: 'trakt', label: 'Trakt', fields: [{ key: 'trakt_entity', label: 'Trakt Sensor' }] }
];

const DEFAULT_EDITOR_VISIBLE_SECTIONS = ['tmdb', 'seer', 'immaculaterr'];

const EDITOR_FIELD_MATCHERS = {
  plex_entity: [(entityId) => entityId.includes('plex_mediarr')],
  jellyfin_entity: [(entityId) => entityId.includes('jellyfin_mediarr')],
  sonarr_entity: [(entityId) => entityId.includes('sonarr_mediarr') && !entityId.includes('sonarr2_mediarr')],
  sonarr2_entity: [(entityId) => entityId.includes('sonarr2_mediarr')],
  radarr_entity: [(entityId) => entityId.includes('radarr_mediarr') && !entityId.includes('radarr2_mediarr')],
  radarr2_entity: [(entityId) => entityId.includes('radarr2_mediarr')],
  trakt_entity: [(entityId) => entityId.includes('trakt_mediarr')],
  seer_entity: [
    (entityId) =>
      entityId.includes('seer_mediarr') &&
      !entityId.includes('trending') &&
      !entityId.includes('discover') &&
      !entityId.includes('popular_movies') &&
      !entityId.includes('popular_tv')
  ],
  seer_trending_entity: [(entityId) => entityId.includes('seer_mediarr_trending')],
  seer_discover_entity: [(entityId) => entityId.includes('seer_mediarr_discover')],
  seer_popular_movies_entity: [(entityId) => entityId.includes('seer_mediarr_popular_movies')],
  seer_popular_tv_entity: [(entityId) => entityId.includes('seer_mediarr_popular_tv')],
  tmdb_entity: [(entityId) => entityId === 'sensor.tmdb_mediarr' || entityId.includes('tmdb_mediarr_trending')],
  tmdb_airing_today_entity: [(entityId) => entityId.includes('tmdb_mediarr_airing_today')],
  tmdb_now_playing_entity: [(entityId) => entityId.includes('tmdb_mediarr_now_playing')],
  tmdb_on_air_entity: [(entityId) => entityId.includes('tmdb_mediarr_on_air')],
  tmdb_upcoming_entity: [(entityId) => entityId.includes('tmdb_mediarr_upcoming')],
  tmdb_popular_movies_entity: [(entityId) => entityId.includes('tmdb_mediarr_popular_movies')],
  tmdb_popular_tv_entity: [(entityId) => entityId.includes('tmdb_mediarr_popular_tv')],
  immaculaterr_movies_entity: [
    (entityId) => entityId.includes('immaculaterr_mediarr_movies'),
    (entityId) => entityId.includes('immaculaterr_mediarr_movie')
  ],
  immaculaterr_tv_entity: [
    (entityId) => entityId.includes('immaculaterr_mediarr_tv'),
    (entityId) => entityId.includes('immaculaterr_mediarr_series')
  ]
};

const fireEditorEvent = (node, type, detail = {}) =>
  node.dispatchEvent(
    new CustomEvent(type, {
      detail,
      bubbles: true,
      composed: true
    })
  );

class MediarrCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config };
    if (!Array.isArray(this._config.visible_sections) || this._config.visible_sections.length === 0) {
      this._config.visible_sections = this._deriveVisibleSections(this._config);
    }
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _getActiveSensorIds() {
    if (!this._hass?.states) return [];
    return Object.entries(this._hass.states)
      .filter(([entityId, stateObj]) => {
        if (!entityId.startsWith('sensor.')) return false;
        if (!stateObj) return false;
        return stateObj.state !== 'unavailable';
      })
      .map(([entityId]) => entityId)
      .sort();
  }

  _getEntityLabel(entityId) {
    const stateObj = this._hass?.states?.[entityId];
    const friendly = stateObj?.attributes?.friendly_name;
    return friendly ? `${friendly} (${entityId})` : entityId;
  }

  _getFieldCandidates(fieldKey) {
    const activeSensorIds = this._getActiveSensorIds();
    const matchers = EDITOR_FIELD_MATCHERS[fieldKey] || [];
    const candidates = activeSensorIds.filter((entityId) =>
      matchers.some((matcher) => matcher(entityId))
    );

    const configured = (this._config?.[fieldKey] || '').toString().trim();
    if (configured && !candidates.includes(configured)) {
      candidates.unshift(configured);
    }

    return [...new Set(candidates)];
  }

  _getAvailableSections() {
    return EDITOR_SECTION_DEFINITIONS
      .map((section) => {
        const fields = section.fields
          .map((field) => ({
            ...field,
            candidates: this._getFieldCandidates(field.key)
          }))
          .filter((field) => field.candidates.length > 0);

        const hasConfiguredField = section.fields.some((field) =>
          (this._config?.[field.key] || '').toString().trim().length > 0
        );

        if (fields.length === 0 && !hasConfiguredField) {
          return null;
        }

        if (fields.length === 0 && hasConfiguredField) {
          return {
            ...section,
            fields: section.fields.map((field) => ({
              ...field,
              candidates: this._getFieldCandidates(field.key)
            }))
          };
        }

        return { ...section, fields };
      })
      .filter(Boolean);
  }

  _deriveVisibleSections(config) {
    const visible = this._getAvailableSections()
      .filter((section) =>
        section.fields.some((field) => (config[field.key] || '').toString().trim().length > 0)
      )
      .map((section) => section.key);

    if (visible.length > 0) return visible;
    const availableDefault = this._getAvailableSections().map((section) => section.key);
    if (availableDefault.length > 0) {
      return DEFAULT_EDITOR_VISIBLE_SECTIONS.filter((sectionKey) =>
        availableDefault.includes(sectionKey)
      );
    }
    return [...DEFAULT_EDITOR_VISIBLE_SECTIONS];
  }

  _isSectionVisible(sectionKey) {
    const visibleSections = Array.isArray(this._config?.visible_sections)
      ? this._config.visible_sections
      : [];
    return visibleSections.includes(sectionKey);
  }

  _updateConfigValue(key, value) {
    const nextConfig = { ...(this._config || {}) };
    if (value === '' || value === null || value === undefined) {
      delete nextConfig[key];
    } else {
      nextConfig[key] = value;
    }
    this._config = nextConfig;
    fireEditorEvent(this, 'config-changed', { config: nextConfig });
  }

  _toggleSection(sectionKey, enabled) {
    const visibleSections = Array.isArray(this._config?.visible_sections)
      ? [...this._config.visible_sections]
      : this._deriveVisibleSections(this._config || {});

    const hasSection = visibleSections.includes(sectionKey);
    if (enabled && !hasSection) {
      const order = EDITOR_SECTION_DEFINITIONS.map((section) => section.key);
      visibleSections.push(sectionKey);
      visibleSections.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    }
    if (!enabled && hasSection) {
      const index = visibleSections.indexOf(sectionKey);
      visibleSections.splice(index, 1);
    }

    this._updateConfigValue('visible_sections', visibleSections);
    this._render();
  }

  _render() {
    if (!this._config || !this._hass) return;
    const availableSections = this._getAvailableSections();

    this.innerHTML = `
      <style>
        .editor-root { display: grid; gap: 16px; padding: 8px 0; }
        .editor-card { border: 1px solid var(--divider-color); border-radius: 10px; padding: 12px; }
        .editor-title { font-weight: 600; margin-bottom: 8px; }
        .editor-subtitle { font-size: 13px; opacity: 0.8; margin-bottom: 10px; }
        .module-list { display: grid; gap: 10px; }
        .module-row { border: 1px solid var(--divider-color); border-radius: 8px; padding: 10px; }
        .module-toggle { display: flex; align-items: center; gap: 8px; font-weight: 500; }
        .field-list { display: grid; gap: 10px; margin-top: 10px; }
        .field-label { font-size: 12px; opacity: 0.75; margin-bottom: 4px; }
        .entity-picker { width: 100%; }
        .global-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); }
        .global-field input, .global-field select { width: 100%; box-sizing: border-box; padding: 8px; border: 1px solid var(--divider-color); border-radius: 6px; background: var(--card-background-color); color: var(--primary-text-color); }
      </style>
      <div class="editor-root">
        <div class="editor-subtitle">Mediarr · Build ${MEDIARR_BUILD}</div>
        <div class="editor-card">
          <div class="editor-title">Data Sources</div>
          <div class="editor-subtitle">Only active Mediarr sensors are shown here.</div>
          <div class="module-list">
            ${availableSections.map((section) => `
              <div class="module-row">
                <label class="module-toggle">
                  <input type="checkbox" data-section-toggle="${section.key}" ${this._isSectionVisible(section.key) ? 'checked' : ''}>
                  <span>${section.label}</span>
                </label>
                ${this._isSectionVisible(section.key) ? `
                  <div class="field-list">
                    ${section.fields.map((field) => `
                      <div>
                        <div class="field-label">${field.label}</div>
                        <select class="entity-picker" data-entity-select="${field.key}">
                          <option value="">Not configured</option>
                          ${field.candidates.map((entityId) => `
                            <option value="${entityId}" ${this._config[field.key] === entityId ? 'selected' : ''}>
                              ${this._getEntityLabel(entityId)}
                            </option>
                          `).join('')}
                        </select>
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            `).join('')}
          </div>
        </div>

        <div class="editor-card">
          <div class="editor-title">General Options</div>
          <div class="global-grid">
            <div class="global-field">
              <label class="field-label" for="mediarr-view-mode">Card View</label>
              <select id="mediarr-view-mode" data-view-mode>
                <option value="compact" ${(this._config.view || 'compact') === 'compact' ? 'selected' : ''}>Compact overview</option>
                <option value="library" ${this._config.view === 'library' ? 'selected' : ''}>Full-page media library</option>
                <option value="legacy" ${this._config.view === 'legacy' ? 'selected' : ''}>Legacy source sections</option>
              </select>
            </div>
            <div class="global-field">
              <label class="field-label">Large view design</label>
              <select data-library-layout><option value="cinema" ${this._config.library_layout!=='classic'?'selected':''}>Cinema</option><option value="classic" ${this._config.library_layout==='classic'?'selected':''}>Classic list and details</option></select>
            </div>
            <div class="global-field">
              <label class="field-label" for="mediarr-compact-items">Compact Posters</label>
              <input id="mediarr-compact-items" type="number" min="1" max="8" data-number-key="compact_items" value="${this._config.compact_items ?? 4}">
            </div>
            <div class="global-field">
              <label class="field-label" for="mediarr-streaming-region">Streaming country</label>
              <input id="mediarr-streaming-region" maxlength="2" placeholder="DE" value="${(/^[A-Z]{2}$/.test(this._config.streaming_region)?this._config.streaming_region:'DE')}" data-streaming-region>
            </div>
            <div class="global-field">
              <div class="field-label">Media Player Entity</div>
              <ha-entity-picker class="entity-picker" data-entity-key="media_player_entity" include-domains="media_player"></ha-entity-picker>
            </div>
            <div class="global-field">
              <div class="field-label">Default Max Items</div>
              <input type="number" min="1" max="100" data-number-key="max_items" value="${this._config.max_items ?? 10}">
            </div>
            <div class="global-field">
              <div class="field-label">Default Days To Check</div>
              <input type="number" min="1" max="365" data-number-key="days_to_check" value="${this._config.days_to_check ?? 60}">
            </div>
            <div class="global-field">
              <div class="field-label">Overlay Opacity (0-1)</div>
              <input type="number" min="0" max="1" step="0.05" data-number-key="opacity" value="${this._config.opacity ?? 0.7}">
            </div>
            <div class="global-field">
              <div class="field-label">Blur Radius</div>
              <input type="number" min="0" max="30" data-number-key="blur_radius" value="${this._config.blur_radius ?? 0}">
            </div>
          </div>
        </div>
      </div>
    `;

    if (availableSections.length === 0) {
      this.querySelector('.module-list').innerHTML = `
        <div class="module-row">
          <div class="editor-subtitle">No active Mediarr sensors found. Configure sensors first, then reopen the editor.</div>
        </div>
      `;
    }

    this.querySelectorAll('[data-section-toggle]').forEach((checkbox) => {
      checkbox.addEventListener('change', (event) => {
        this._toggleSection(event.currentTarget.dataset.sectionToggle, Boolean(event.currentTarget.checked));
      });
    });

    this.querySelectorAll('[data-entity-select]').forEach((select) => {
      const key = select.dataset.entitySelect;
      select.addEventListener('change', (event) => {
        this._updateConfigValue(key, event.currentTarget.value || '');
      });
    });

    this.querySelectorAll('ha-entity-picker').forEach((picker) => {
      const key = picker.dataset.entityKey;
      picker.hass = this._hass;
      picker.value = this._config[key] || '';
      picker.addEventListener('value-changed', (event) => {
        this._updateConfigValue(key, event.detail?.value || '');
      });
    });

    this.querySelector('[data-view-mode]')?.addEventListener('change', event => this._updateConfigValue('view', event.target.value));
    this.querySelector('[data-library-layout]')?.addEventListener('change',event=>this._updateConfigValue('library_layout',event.target.value));
    this.querySelector('[data-streaming-region]')?.addEventListener('change',event=>{const region=event.target.value.trim().toUpperCase();if(/^[A-Z]{2}$/.test(region))this._updateConfigValue('streaming_region',region);});

    this.querySelectorAll('[data-number-key]').forEach((input) => {
      input.addEventListener('change', (event) => {
        const key = event.currentTarget.dataset.numberKey;
        const rawValue = event.currentTarget.value;
        const parsed = rawValue === '' ? '' : Number(rawValue);
        this._updateConfigValue(key, Number.isFinite(parsed) ? parsed : '');
      });
    });
  }
}

customElements.define('mediarr-card', MediarrCard);
customElements.define('mediarr-card-editor', MediarrCardEditor);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "mediarr-card",
  name: "Mediarr Card",
  description: "A modular card for displaying media from various sources",
  preview: true
});
