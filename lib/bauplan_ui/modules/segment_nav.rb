# frozen_string_literal: true

module BauplanUI
  register :segment_nav, kind: :group,
    required: {label: :text, items: {min: 2, list: {
      data_hooks: :link, record: {label: :text, href: :href},
      optional: INTERACTION.slice(:frame, :target, :rel).merge(current: :bool, icon: :icon, badge: :text, data: :attrs)
    }}}, optional: BASE do |n|
    if n[:items].count { |item| item[:current] } > 1
      nav_fail("segment_nav.items", "only one destination may be current")
    end

    nav(**attrs(n), class: "bpu-segment-nav", aria_label: n[:label]) do
      n[:items].each do |item|
        nav_link(item, "bpu-nav-link")
      end
    end
  end
end
