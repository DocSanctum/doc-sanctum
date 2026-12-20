import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { VueQueryPlugin, QueryClient } from '@tanstack/vue-query'
import ShareQrCode from '../src/components/Viewer/ShareQrCode.vue'
import SharedLinksSection from '../src/components/Settings/SharedLinksSection.vue'
import { en } from '../src/i18n/locales/en'
import type { ShareLink, ShareSettings } from '../src/types'

const i18n = () => createI18n({ legacy: false, locale: 'en', messages: { en } })

describe('ShareQrCode', () => {
  it('draws the link as an SVG QR code', () => {
    const wrapper = mount(ShareQrCode, {
      props: { url: 'http://192.168.1.10:8020/share/abc' },
      global: { plugins: [i18n()] },
    })
    const svg = wrapper.find('svg.share-qr')
    expect(svg.attributes('viewBox')).toMatch(/^0 0 \d+ \d+$/)
    expect(wrapper.find('path').attributes('d')).toMatch(/^M\d+,\d+h1v1h-1z/)
    expect(wrapper.find('.share-qr-local').exists()).toBe(false)
  })

  it('suggests an IP address when the link uses a .local name', () => {
    const wrapper = mount(ShareQrCode, {
      props: { url: 'http://my-mac.local:8020/share/abc' },
      global: { plugins: [i18n()] },
    })
    expect(wrapper.find('.share-qr-local').text()).toContain('Settings')
  })
})

describe('SharedLinksSection QR toggle', () => {
  function mountSection(settings: Partial<ShareSettings>) {
    const queryClient = new QueryClient()
    const link: ShareLink = {
      id: 'l1',
      token: 'tok',
      source_id: 's1',
      source_name: 'wiki',
      path: 'a.md',
      label: null,
      created_at: '2026-12-01T00:00:00Z',
      last_accessed_at: null,
      access_count: 0,
      available: true,
    }
    queryClient.setQueryData(['share-links'], [link])
    queryClient.setQueryData(['share-settings'], {
      base_url: '',
      suggested_base_url: '',
      remote_port: 8020,
      remote_reachable: true,
      ...settings,
    })
    return mount(SharedLinksSection, {
      global: { plugins: [i18n(), [VueQueryPlugin, { queryClient }]] },
    })
  }

  it('opens and closes a QR code for a link', async () => {
    const wrapper = mountSection({ base_url: 'http://192.168.1.10:8020' })
    expect(wrapper.find('svg.share-qr').exists()).toBe(false)
    await wrapper.find('.share-qr-toggle').trigger('click')
    expect(wrapper.find('svg.share-qr').exists()).toBe(true)
    await wrapper.find('.share-qr-toggle').trigger('click')
    expect(wrapper.find('svg.share-qr').exists()).toBe(false)
  })

  it('hides the QR button while the base URL is only a placeholder', () => {
    expect(mountSection({}).find('.share-qr-toggle').exists()).toBe(false)
  })
})
