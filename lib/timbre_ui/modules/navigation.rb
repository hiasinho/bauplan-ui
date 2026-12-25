# frozen_string_literal: true

# Navigation, disclosure and spatial structure. Every node is one typed object:
# items are records, bodies are slots, and ids/ARIA relationships are generated.
module Timbre
  NAV_BODY = {slot: %i[layout action control content group media], min: 1}.freeze
  NAV_LINK = {label: :text, href: :href}.freeze

  class View
    # Cross-field rules the declarative contract cannot express yet.
    def nav_fail(path, message) = raise(Invalid.new(path, message))

    def nav_link(item, css, **own)
      a(href: item[:href], class: css, aria_current: item[:current] ? "page" : nil, **own) do
        glyph(item[:icon]) if item[:icon]
        span(class: "tmb-nav-label") { plain item[:label] }
        span(class: "tmb-nav-badge") { plain item[:badge] } if item[:badge]
      end
    end

    def nav_step(label, icon, href, rel)
      own = href ? {href: href, rel: rel} : {role: "link", aria_disabled: "true"}
      a(**own, class: "tmb-page", data_tmb_step: rel) do
        glyph(icon) if rel == "prev"
        span { plain label }
        glyph(icon) if rel == "next"
      end
    end
  end

  register :accordion, kind: :group,
    required: {items: {list: {record: {title: :text, children: NAV_BODY},
      optional: {detail: :text, icon: :icon, open: :bool, disabled: :bool}}}},
    optional: BASE.merge(multiple: :bool, level: %w[2 3 4], variant: %w[panel plain]) do |n|
    if !n[:multiple] && n[:items].count { |item| item[:open] && !item[:disabled] } > 1
      nav_fail("accordion.items", "only one item may be open unless multiple is true")
    end
    group = next_id
    heading = "h#{n.fetch(:level, '3')}".to_sym
    div(**attrs(n), class: "tmb-accordion", data_tmb_variant: n.fetch(:variant, "panel")) do
      n[:items].each do |item|
        face = lambda do
          glyph(item[:icon]) if item[:icon]
          span(class: "tmb-disclosure-face") do
            tag(heading) { plain item[:title] }
            small { plain item[:detail] } if item[:detail]
          end
        end
        if item[:disabled]
          # <details> has no disabled state, so an unavailable section is not a control.
          div(class: "tmb-disclosure", data_tmb_disabled: true) do
            div(class: "tmb-disclosure-head") { face.call; glyph("lock"); span(class: "tmb-sr") { plain "Unavailable" } }
          end
        else
          details(class: "tmb-disclosure", name: n[:multiple] ? nil : group, open: item[:open]) do
            summary(class: "tmb-disclosure-head") { face.call; glyph("chevron-down") }
            div(class: "tmb-disclosure-body") { nodes(item[:children]) }
          end
        end
      end
    end
  end

  register :collapsible, kind: :group, required: {label: :text, children: NAV_BODY},
    optional: BASE.merge(open_label: :text, detail: :text, icon: :icon, open: :bool, disabled: :bool,
      preview: NAV_BODY) do |n|
    div(**attrs(n.except(:disabled)), class: "tmb-collapsible") do
      div(class: "tmb-collapsible-preview") { nodes(n[:preview]) } if n[:preview]
      if n[:disabled]
        div(class: "tmb-collapsible-head", data_tmb_disabled: true) do
          glyph(n[:icon]) if n[:icon]
          span { plain n[:label] }
          small { plain n[:detail] } if n[:detail]
          glyph("lock")
          span(class: "tmb-sr") { plain "Unavailable" }
        end
      else
        details(open: n[:open]) do
          summary(class: "tmb-collapsible-head") do
            glyph(n[:icon]) if n[:icon]
            if n[:open_label]
              span(data_tmb_when: "closed") { plain n[:label] }
              span(data_tmb_when: "open") { plain n[:open_label] }
            else
              span { plain n[:label] }
            end
            small { plain n[:detail] } if n[:detail]
            glyph("chevrons-up-down")
          end
          div(class: "tmb-collapsible-body") { nodes(n[:children]) }
        end
      end
    end
  end

  register :breadcrumb, kind: :content,
    required: {items: {list: {record: {label: :text}, optional: {href: :href, icon: :icon}}}},
    optional: BASE.merge(label: :text, max: {integer: [2, 12]}) do |n|
    items = n[:items]
    limit = n.fetch(:max, 4)
    middle = items.length > limit ? items[1...(items.length - limit + 1)] : []
    crumb = lambda do |item, css|
      if item[:href]
        nav_link(item, css)
      else
        span(class: css) { glyph(item[:icon]) if item[:icon]; span { plain item[:label] } }
      end
    end
    nav(**attrs(n), class: "tmb-crumbs", aria_label: n.fetch(:label, "Breadcrumb")) do
      ol do
        items.each_with_index do |item, i|
          if middle.any? && i == 1
            key = next_id
            li do
              button(type: "button", class: "tmb-crumb", popovertarget: key, aria_label: "Show #{middle.length} hidden levels") { glyph("ellipsis") }
              div(id: key, class: "tmb-flyout tmb-crumb-menu", popover: "auto", data_tmb_flyout: true) do
                ol { middle.each { |hidden| li { crumb.call(hidden, "tmb-nav-link") } } }
              end
              glyph("chevron-right")
            end
          end
          next if i.positive? && i <= middle.length
          last = i == items.length - 1
          li do
            if last && !item[:href]
              span(class: "tmb-crumb", aria_current: "page") { glyph(item[:icon]) if item[:icon]; span { plain item[:label] } }
            else
              crumb.call(last ? item.merge(current: true) : item, "tmb-crumb")
            end
            glyph("chevron-right") unless last
          end
        end
      end
    end
  end

  register :navigation_menu, kind: :group, required: {label: :text, items: {list: {
    record: {label: :text}, optional: {href: :href, icon: :icon, current: :bool, intro: :text,
      links: {list: {record: NAV_LINK, optional: {detail: :text, icon: :icon, current: :bool}}},
      feature: {record: {title: :text, href: :href, src: :src}, optional: {detail: :text}}}}}},
    optional: BASE do |n|
    nav(**attrs(n), class: "tmb-navmenu", aria_label: n[:label]) do
      ul(class: "tmb-navmenu-list") do
        n[:items].each_with_index do |item, i|
          if item.key?(:href) == item.key?(:links)
            nav_fail("navigation_menu.items[#{i}]", "expected exactly one of href or links")
          end
          nav_fail("navigation_menu.items[#{i}]", "intro and feature require links") if item[:href] && (item[:intro] || item[:feature])
          li do
            if item[:href]
              nav_link(item, "tmb-navmenu-top")
            else
              key = next_id
              inside = item[:links].any? { |link| link[:current] }
              button(type: "button", class: "tmb-navmenu-top", popovertarget: key,
                     data_tmb_inside: item[:current] || inside) do
                glyph(item[:icon]) if item[:icon]
                span { plain item[:label] }
                glyph("chevron-down")
              end
              div(id: key, class: "tmb-flyout tmb-navmenu-panel", popover: "auto", data_tmb_flyout: true, data_tmb_feature: !!item[:feature]) do
                if (feature = item[:feature])
                  a(href: feature[:href], class: "tmb-navmenu-feature") do
                    img(src: feature[:src], alt: "", loading: "lazy")
                    span { strong { plain feature[:title] }; small { plain feature[:detail] } if feature[:detail] }
                  end
                end
                div do
                  p { plain item[:intro] } if item[:intro]
                  ul do
                    item[:links].each do |link|
                      li do
                        a(href: link[:href], class: "tmb-navmenu-link", aria_current: link[:current] ? "page" : nil) do
                          span(class: "tmb-navmenu-icon") { glyph(link[:icon]) } if link[:icon]
                          span { strong { plain link[:label] }; small { plain link[:detail] } if link[:detail] }
                        end
                      end
                    end
                  end
                end
              end
            end
          end
        end
      end
    end
  end

  register :pagination, kind: :control, required: {mode: %w[pages cursor]},
    optional: BASE.merge(label: :text, page: {integer: [1, 1_000_000]}, pages: {integer: [1, 1_000_000]}, href: :href,
      previous: :href, next: :href, siblings: {integer: [0, 2]}, summary: :text),
    rules: [{when: {mode: "pages"}, require: %i[page pages href], exclude: %i[previous next]},
            {when: {mode: "cursor"}, exclude: %i[page pages href siblings]}] do |n|
    numbered = n[:mode] == "pages"
    if numbered
      nav_fail("pagination.page", "expected 1 to #{n[:pages]}, got #{n[:page]}") if n[:page] > n[:pages]
      nav_fail("pagination.href", "expected a {page} placeholder, for example /tracks?page={page}") unless n[:href].include?("{page}")
    end
    link = ->(page) { n[:href].gsub("{page}", page.to_s) }
    back = numbered ? (link.(n[:page] - 1) if n[:page] > 1) : n[:previous]
    ahead = numbered ? (link.(n[:page] + 1) if n[:page] < n[:pages]) : n[:next]
    nav(**attrs(n), class: "tmb-pages", aria_label: n.fetch(:label, "Pagination")) do
      p { plain n[:summary] } if n[:summary]
      div(class: "tmb-pages-row") do
        nav_step("Previous", "chevron-left", back, "prev")
        if numbered
          reach = n.fetch(:siblings, 1)
          around = ((n[:page] - reach)..(n[:page] + reach)).to_a
          # Keep the control a constant width near either edge.
          around |= (1..(3 + 2 * reach)).to_a if n[:page] <= 2 + reach
          around |= ((n[:pages] - 2 - 2 * reach)..n[:pages]).to_a if n[:page] >= n[:pages] - 1 - reach
          shown = ([1, n[:pages]] | around).select { |i| i.between?(1, n[:pages]) }.sort
          shown = shown.flat_map { |i| shown.include?(i - 2) && !shown.include?(i - 1) ? [i - 1, i] : [i] }
          ol(class: "tmb-pages-list") do
            shown.each_with_index do |i, at|
              li(class: "tmb-pages-gap") { glyph("ellipsis"); span(class: "tmb-sr") { plain "Skipped pages" } } if at.positive? && i > shown[at - 1] + 1
              li do
                a(href: link.(i), class: "tmb-page", aria_label: "Page #{i}", aria_current: i == n[:page] ? "page" : nil) { plain i.to_s }
              end
            end
          end
          span(class: "tmb-pages-compact") { plain "Page #{n[:page]} of #{n[:pages]}" }
        end
        nav_step("Next", "chevron-right", ahead, "next")
      end
    end
  end

  register :sidebar, kind: :screen,
    required: {label: :text, brand: {record: {title: :text}, optional: {detail: :text, href: :href, icon: :icon, src: :src}},
      groups: {list: {record: {links: {list: {record: {label: :text}, optional: {href: :href, icon: :icon, badge: :text, current: :bool, open: :bool,
        links: {list: {record: NAV_LINK, optional: {badge: :text, current: :bool}}}}}}}, optional: {label: :text}}},
      children: {slot: %i[layout action control content group media screen], min: 1}},
    optional: BASE.merge(mode: %w[page embedded], collapsed: :bool, header: {slot: %i[layout action control content group]},
      footer: {slot: %i[layout action control content group]}) do |n|
    page = n.fetch(:mode, "page") == "page"
    panel, main = next_id, next_id
    collapsed = !!n[:collapsed]
    div(**attrs(n), class: "tmb-sidebar", data_tmb_mode: n.fetch(:mode, "page"), data_tmb_sidebar: true, data_tmb_collapsed: collapsed.to_s) do
      a(href: "##{main}", class: "tmb-sidebar-skip") { plain "Skip to content" } if page
      div(class: "tmb-sidebar-frame") do
        # One element, two presentations: inline when wide, native popover drawer when narrow.
        div(id: panel, class: "tmb-sidebar-panel", popover: "auto") do
          brand = n[:brand]
          tag(brand[:href] ? :a : :div, class: "tmb-sidebar-brand", href: brand[:href]) do
            span(class: "tmb-sidebar-mark") { brand[:src] ? img(src: brand[:src], alt: "") : glyph(brand.fetch(:icon, "audio-lines")) }
            span(class: "tmb-nav-label") { strong { plain brand[:title] }; small { plain brand[:detail] } if brand[:detail] }
          end
          nav(aria_label: n[:label]) do
            n[:groups].each_with_index do |group, g|
              heading = next_id if group[:label]
              p(id: heading, class: "tmb-sidebar-heading") { plain group[:label] } if heading
              ul(aria_labelledby: heading) do
                group[:links].each_with_index do |item, i|
                  if item.key?(:href) == item.key?(:links)
                    nav_fail("sidebar.groups[#{g}].links[#{i}]", "expected exactly one of href or links")
                  end
                  li do
                    if item[:href]
                      nav_link(item, "tmb-nav-link", title: collapsed ? item[:label] : nil)
                    else
                      details(open: item[:open] || item[:links].any? { |link| link[:current] }) do
                        summary(class: "tmb-nav-link", title: collapsed ? item[:label] : nil) do
                          glyph(item[:icon]) if item[:icon]
                          span(class: "tmb-nav-label") { plain item[:label] }
                          span(class: "tmb-nav-badge") { plain item[:badge] } if item[:badge]
                          glyph("chevron-right")
                        end
                        ul { item[:links].each { |child| li { nav_link(child, "tmb-nav-link") } } }
                      end
                    end
                  end
                end
              end
            end
          end
          div(class: "tmb-sidebar-foot") { nodes(n[:footer]) } if n[:footer]
        end
        div(class: "tmb-sidebar-main") do
          header(class: "tmb-sidebar-bar") do
            button(type: "button", class: "tmb-sidebar-toggle", data_tmb_toggle: "drawer", popovertarget: panel, aria_label: "Open #{n[:label]}") { glyph("menu") }
            button(type: "button", class: "tmb-sidebar-toggle", data_tmb_toggle: "rail", aria_controls: panel, aria_expanded: (!collapsed).to_s,
                   aria_label: n[:label]) { glyph("panel-left") }
            div(class: "tmb-sidebar-header") { nodes(n[:header]) } if n[:header]
          end
          tag(page ? :main : :div, id: main, class: "tmb-sidebar-content", tabindex: page ? -1 : nil) { nodes(n[:children]) }
        end
      end
    end
  end

  register :tabs, kind: :group, required: {label: :text, items: {list: {
    record: {value: :text, label: :text, children: NAV_BODY}, optional: {icon: :icon, badge: :text, disabled: :bool}}}},
    optional: BASE.merge(value: :text, variant: %w[line pill], orientation: %w[horizontal vertical], activation: %w[automatic manual]) do |n|
    items = n[:items]
    values = items.map { |item| item[:value] }
    nav_fail("tabs.items", "values must be unique") unless values.uniq == values
    usable = items.reject { |item| item[:disabled] }.map { |item| item[:value] }
    nav_fail("tabs.items", "at least one tab must be enabled") if usable.empty?
    value = n.fetch(:value, usable.first)
    nav_fail("tabs.value", "expected an enabled tab: #{usable.join(', ')}") unless usable.include?(value)
    vertical = n[:orientation] == "vertical"
    keys = items.map { next_id }
    div(**attrs(n), class: "tmb-tabs", data_tmb_variant: n.fetch(:variant, "line"), data_tmb_orientation: vertical ? "vertical" : "horizontal") do
      div(role: "tablist", class: "tmb-tabs-list", aria_label: n[:label], aria_orientation: vertical ? "vertical" : nil,
          data_tmb_activation: n.fetch(:activation, "automatic")) do
        items.each_with_index do |item, i|
          on = item[:value] == value
          button(type: "button", role: "tab", id: "#{keys[i]}-tab", class: "tmb-tab", aria_controls: keys[i], aria_selected: on.to_s,
                 tabindex: on ? 0 : -1, disabled: item[:disabled], data_tmb_value: item[:value]) do
            glyph(item[:icon]) if item[:icon]
            span { plain item[:label] }
            span(class: "tmb-nav-badge") { plain item[:badge] } if item[:badge]
          end
        end
      end
      items.each_with_index do |item, i|
        div(role: "tabpanel", id: keys[i], class: "tmb-tabs-panel", aria_labelledby: "#{keys[i]}-tab", tabindex: 0,
            hidden: item[:value] != value) { nodes(item[:children]) }
      end
    end
  end

  register :carousel, kind: :group, required: {label: :text, slides: {list: {
    record: {children: NAV_BODY}, optional: {label: :text}}}},
    optional: BASE.merge(show: %w[1 2 3], hidden_label: :bool) do |n|
    track = next_id
    total = n[:slides].length
    section(**attrs(n), class: "tmb-carousel", aria_roledescription: "carousel", aria_label: n[:label], data_tmb_show: n.fetch(:show, "1")) do
      div(class: "tmb-carousel-head") do
        strong(class: n[:hidden_label] ? "tmb-sr" : nil) { plain n[:label] }
        span(class: "tmb-carousel-count", role: "status") { plain "1 of #{total}" }
        [["prev", "Previous slide", "chevron-left"], ["next", "Next slide", "chevron-right"]].each do |step, label, icon|
          button(type: "button", class: "tmb-carousel-step", data_tmb_slide: step, aria_controls: track, aria_label: label,
                 disabled: step == "prev" || total == 1) { glyph(icon) }
        end
      end
      div(id: track, class: "tmb-carousel-track", role: "group", tabindex: 0, aria_label: "#{n[:label]} slides", data_tmb_track: true) do
        n[:slides].each_with_index do |slide, i|
          div(class: "tmb-carousel-slide", role: "group", aria_roledescription: "slide",
              aria_label: [slide[:label], "#{i + 1} of #{total}"].compact.join(", ")) { nodes(slide[:children]) }
        end
      end
    end
  end

  # Enumerated sizes keep first paint correct without an inline style attribute (strict CSP).
  register :resizable, kind: :group, required: {label: :text, first: NAV_BODY, second: NAV_BODY},
    optional: BASE.merge(orientation: %w[horizontal vertical], size: %w[20 25 30 35 40 50 60 65 70 75 80],
      min: {integer: [10, 90]}, max: {integer: [10, 90]}, height: %w[sm md lg], disabled: :bool) do |n|
    size, min, max = n.fetch(:size, "50").to_i, n.fetch(:min, 20), n.fetch(:max, 80)
    nav_fail("resizable", "expected min <= size <= max, got #{min}, #{size}, #{max}") unless size.between?(min, max)
    first = next_id
    vertical = n[:orientation] == "vertical"
    div(**attrs(n.except(:disabled)), class: "tmb-resizable", data_tmb_orientation: vertical ? "vertical" : "horizontal", data_tmb_height: n.fetch(:height, vertical ? "md" : nil)) do
      div(class: "tmb-resizable-frame", data_tmb_size: size) do
        div(id: first, class: "tmb-resizable-pane", data_tmb_pane: true) { nodes(n[:first]) }
        div(class: "tmb-resizable-handle", role: "separator", aria_label: n[:label], aria_controls: first,
            aria_orientation: vertical ? "horizontal" : "vertical", aria_valuemin: min, aria_valuemax: max, aria_valuenow: size,
            aria_disabled: n[:disabled] ? "true" : nil, tabindex: n[:disabled] ? nil : 0, data_tmb_initial: size) do
          span { glyph(vertical ? "grip-horizontal" : "grip-vertical") }
        end
        div(class: "tmb-resizable-pane", data_tmb_pane: true) { nodes(n[:second]) }
      end
    end
  end

  register :scroll_area, kind: :group, required: {label: :text, children: NAV_BODY},
    optional: BASE.merge(axis: %w[vertical horizontal both], height: %w[sm md lg], gap: GAP) do |n|
    axis = n.fetch(:axis, "vertical")
    div(**attrs(n), class: "tmb-scrollarea", role: "region", tabindex: 0, aria_label: n[:label], data_tmb_axis: axis,
        data_tmb_height: n.fetch(:height, axis == "horizontal" ? nil : "md")) do
      div(class: "tmb-scrollarea-body", data_gap: n.fetch(:gap, "md")) { nodes(n[:children]) }
    end
  end

  register :direction, kind: :layout, required: {dir: %w[ltr rtl auto], children: NAV_BODY},
    optional: BASE.merge(lang: :text, gap: GAP) do |n|
    div(**attrs(n), class: "tmb-direction tmb-stack", dir: n[:dir], lang: n[:lang], data_gap: n.fetch(:gap, "md")) { nodes(n[:children]) }
  end

  register :aspect_ratio, kind: :media, required: {ratio: %w[1/1 4/3 3/2 16/9 21/9 3/4 9/16], child: {node: %i[media content group layout action control]}},
    optional: BASE.merge(fit: %w[cover contain], caption: :text) do |n|
    figure(**attrs(n), class: "tmb-ratio", data_tmb_ratio: n[:ratio], data_tmb_fit: n.fetch(:fit, "cover")) do
      div(class: "tmb-ratio-box") { draw(n[:child]) }
      figcaption { plain n[:caption] } if n[:caption]
    end
  end
end
