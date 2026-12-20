// Every demo from the docs, each rendered as it is. Copy the ones you need into your app.
import D0 from './docs/demos/checkbox'
import D1 from './docs/demos/checkbox-colors'
import D2 from './docs/demos/glass-accordion-basic'
import D3 from './docs/demos/glass-accordion-tiles'
import D4 from './docs/demos/glass-action-button-basic'
import D5 from './docs/demos/glass-action-button-reset'
import D6 from './docs/demos/glass-badge-basic'
import D7 from './docs/demos/glass-badge-colors'
import D8 from './docs/demos/glass-badge-dock'
import D9 from './docs/demos/glass-badge-inline'
import D10 from './docs/demos/glass-badge-palette'
import D11 from './docs/demos/glass-badge-product'
import D12 from './docs/demos/glass-badge-tint'
import D13 from './docs/demos/glass-button-clear'
import D14 from './docs/demos/glass-button-corners'
import D15 from './docs/demos/glass-button-group-basic'
import D16 from './docs/demos/glass-button-group-split'
import D17 from './docs/demos/glass-button-group-vertical'
import D18 from './docs/demos/glass-button-link'
import D19 from './docs/demos/glass-button-props'
import D20 from './docs/demos/glass-button-pull'
import D21 from './docs/demos/glass-button-scrim'
import D22 from './docs/demos/glass-button-tinted'
import D23 from './docs/demos/glass-card-basic'
import D24 from './docs/demos/glass-card-widgets'
import D25 from './docs/demos/glass-carousel-basic'
import D26 from './docs/demos/glass-carousel-vertical'
import D27 from './docs/demos/glass-date-reel-basic'
import D28 from './docs/demos/glass-dialog-alert'
import D29 from './docs/demos/glass-dialog-basic'
import D30 from './docs/demos/glass-dialog-inline'
import D31 from './docs/demos/glass-dialog-stack'
import D32 from './docs/demos/glass-dropdown-menu-basic'
import D33 from './docs/demos/glass-dropdown-menu-group'
import D34 from './docs/demos/glass-dropdown-menu-stretch'
import D35 from './docs/demos/glass-input-basic'
import D36 from './docs/demos/glass-menu-basic'
import D37 from './docs/demos/glass-menu-options'
import D38 from './docs/demos/glass-menu-sides'
import D39 from './docs/demos/glass-popover-basic'
import D40 from './docs/demos/glass-search-basic'
import D41 from './docs/demos/glass-select-basic'
import D42 from './docs/demos/glass-slide-to-confirm-compact'
import D43 from './docs/demos/glass-slide-to-confirm-mirror'
import D44 from './docs/demos/glass-sweep-basic'
import D45 from './docs/demos/glass-sweep-options'
import D46 from './docs/demos/glass-tabs-basic'
import D47 from './docs/demos/glass-tabs-icons'
import D48 from './docs/demos/glass-tabs-vertical'
import D49 from './docs/demos/glass-toast-basic'
import D50 from './docs/demos/glass-toast-custom'
import D51 from './docs/demos/glass-toast-types'
import D52 from './docs/demos/range-slider'
import D53 from './docs/demos/range-slider-colors'
import D54 from './docs/demos/switch'
import D55 from './docs/demos/switch-colors'

const demos = [
  { name: 'checkbox', C: D0 },
  { name: 'checkbox-colors', C: D1 },
  { name: 'glass-accordion-basic', C: D2 },
  { name: 'glass-accordion-tiles', C: D3 },
  { name: 'glass-action-button-basic', C: D4 },
  { name: 'glass-action-button-reset', C: D5 },
  { name: 'glass-badge-basic', C: D6 },
  { name: 'glass-badge-colors', C: D7 },
  { name: 'glass-badge-dock', C: D8 },
  { name: 'glass-badge-inline', C: D9 },
  { name: 'glass-badge-palette', C: D10 },
  { name: 'glass-badge-product', C: D11 },
  { name: 'glass-badge-tint', C: D12 },
  { name: 'glass-button-clear', C: D13 },
  { name: 'glass-button-corners', C: D14 },
  { name: 'glass-button-group-basic', C: D15 },
  { name: 'glass-button-group-split', C: D16 },
  { name: 'glass-button-group-vertical', C: D17 },
  { name: 'glass-button-link', C: D18 },
  { name: 'glass-button-props', C: D19 },
  { name: 'glass-button-pull', C: D20 },
  { name: 'glass-button-scrim', C: D21 },
  { name: 'glass-button-tinted', C: D22 },
  { name: 'glass-card-basic', C: D23 },
  { name: 'glass-card-widgets', C: D24 },
  { name: 'glass-carousel-basic', C: D25 },
  { name: 'glass-carousel-vertical', C: D26 },
  { name: 'glass-date-reel-basic', C: D27 },
  { name: 'glass-dialog-alert', C: D28 },
  { name: 'glass-dialog-basic', C: D29 },
  { name: 'glass-dialog-inline', C: D30 },
  { name: 'glass-dialog-stack', C: D31 },
  { name: 'glass-dropdown-menu-basic', C: D32 },
  { name: 'glass-dropdown-menu-group', C: D33 },
  { name: 'glass-dropdown-menu-stretch', C: D34 },
  { name: 'glass-input-basic', C: D35 },
  { name: 'glass-menu-basic', C: D36 },
  { name: 'glass-menu-options', C: D37 },
  { name: 'glass-menu-sides', C: D38 },
  { name: 'glass-popover-basic', C: D39 },
  { name: 'glass-search-basic', C: D40 },
  { name: 'glass-select-basic', C: D41 },
  { name: 'glass-slide-to-confirm-compact', C: D42 },
  { name: 'glass-slide-to-confirm-mirror', C: D43 },
  { name: 'glass-sweep-basic', C: D44 },
  { name: 'glass-sweep-options', C: D45 },
  { name: 'glass-tabs-basic', C: D46 },
  { name: 'glass-tabs-icons', C: D47 },
  { name: 'glass-tabs-vertical', C: D48 },
  { name: 'glass-toast-basic', C: D49 },
  { name: 'glass-toast-custom', C: D50 },
  { name: 'glass-toast-types', C: D51 },
  { name: 'range-slider', C: D52 },
  { name: 'range-slider-colors', C: D53 },
  { name: 'switch', C: D54 },
  { name: 'switch-colors', C: D55 }
]

export default function App() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 48, padding: 24, maxWidth: 960, margin: '0 auto' }}>
      {demos.map(({ name, C }) => (
        <section key={name} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12, color: '#66666e', fontFamily: 'ui-monospace, monospace' }}>{name}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
            <C />
          </div>
        </section>
      ))}
    </div>
  )
}
