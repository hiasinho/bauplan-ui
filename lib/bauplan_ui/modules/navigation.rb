# frozen_string_literal: true

# Navigation, disclosure and spatial structure. Every node is one typed object:
# items are records, bodies are slots, and ids/ARIA relationships are generated.
module BauplanUI
  NAV_BODY = {slot: %i[layout action control content group media], min: 1}.freeze
  NAV_LINK = {label: :text}.freeze
  # A pager owns its method and rel; the rest of the shared interaction applies.
  PAGER_INTERACTION = INTERACTION.slice(:href, :action, :frame, :target, :disabled).freeze
  # The browser rewrites the carousel count, so it needs the same templates.
  CAROUSEL_TEXT = ENGLISH.fetch(:carousel).slice(*%i[position range]).freeze

  class View
    # Cross-field rules the declarative contract cannot express yet.
    def nav_fail(path, message) = raise(Invalid.new(path, message))

    # Destinations need a binding; a disabled one may be announced before it exists.
    def nav_bound(item, path)
      nav_fail(path, "expected href or action") unless BauplanUI.bound?(item) || item[:disabled]
    end

    # Entries either activate or disclose links, never both.
    def nav_entry(item, path)
      if item.key?(:links)
        extra = item.keys & INTERACTION.keys
        nav_fail(path, "expected exactly one of href, action or links") if extra.intersect?(%i[href action])
        nav_fail("#{path}.#{extra.first}", "requires href or action, not links") if extra.any?
        item[:links].each_with_index { |link, i| nav_bound(link, "#{path}.links[#{i}]") }
      elsif !BauplanUI.bound?(item) && !item[:disabled]
        nav_fail(path, "expected exactly one of href, action or links")
      end
    end

    def nav_link(item, css, **own)
      action_tag(item, **attrs(item), class: css, aria_current: item[:current] ? "page" : nil, **own) do
        glyph(item[:icon]) if item[:icon]
        span(class: "bpu-nav-label") { plain item[:label] }
        span(class: "bpu-nav-badge") { plain item[:badge] } if item[:badge]
      end
    end

    # One bar for the standalone node and for a sidebar's primary links.
    def nav_bar(items, label, mode, **own)
      nav(**own, class: "bpu-bottomnav", aria_label: label, data_bpu_mode: mode) do
        ul do
          items.each do |item|
            li do
              action_tag(item, class: "bpu-bottomnav-link", aria_current: item[:current] ? "page" : nil) do
                glyph(item[:icon])
                span(class: "bpu-bottomnav-label") { plain item[:label] }
                span(class: "bpu-bottomnav-badge") { span(class: "bpu-nav-badge") { plain item[:badge] } } if item[:badge]
              end
            end
          end
        end
      end
    end

    def nav_bar_rules(items, path)
      nav_fail(path, "expected 2 to 5 destinations, got #{items.length}") unless items.length.between?(2, 5)
      nav_fail(path, "only one destination may be current") if items.count { |item| item[:current] } > 1
    end

    # Actions receive their record as a Stimulus param, for example event.params.page.
    def nav_param(item, name, value)
      item[:action] ? {"data-#{item[:action].split('#').first}-#{name}-param": value} : {}
    end

    def nav_page(n, page, href, rel: nil, **own, &body)
      item = n.slice(:action, :frame, :target, :disabled)
      if n[:action]
        own = own.merge(nav_param(n, "page", page), data_page: page)
      else
        item = item.merge(href: href, rel: rel)
      end
      action_tag(item, class: "bpu-page", **own, &body)
    end

    def nav_step(n, label, icon, page, href, rel)
      face = proc do
        glyph(icon) if rel == "prev"
        span(class: "bpu-page-word") { plain label }
        glyph(icon) if rel == "next"
      end
      if page || href
        nav_page(n, page, href, rel: rel, data_bpu_step: rel, &face)
      elsif n[:action] || n[:disabled]
        action_tag({disabled: true}, class: "bpu-page", data_bpu_step: rel, &face)
      else
        a(role: "link", aria_disabled: "true", class: "bpu-page", data_bpu_step: rel, &face)
      end
    end
  end

  register :accordion, kind: :group,
    required: {items: {list: {record: {title: :inline_label, children: NAV_BODY},
      optional: {detail: :text, icon: :icon, badge: BADGE_FACE, open: :bool, disabled: :bool}}}},
    optional: BASE.merge(multiple: :bool, level: %w[2 3 4], variant: %w[panel plain]) do |n|
    if !n[:multiple] && n[:items].count { |item| item[:open] && !item[:disabled] } > 1
      nav_fail("accordion.items", "only one item may be open unless multiple is true")
    end
    group = next_id
    heading = "h#{n.fetch(:level, '3')}".to_sym
    div(**attrs(n), class: "bpu-accordion", data_bpu_variant: n.fetch(:variant, "panel")) do
      n[:items].each do |item|
        # A summary can contain one heading. Its entire face is phrasing content.
        face = proc do
          tag(heading, class: "bpu-disclosure-row") do
            glyph(item[:icon]) if item[:icon]
            span(class: "bpu-disclosure-main") do
              span(class: "bpu-disclosure-face") do
                span(class: "bpu-disclosure-title") { inline_text(item[:title], links: false) }
                small { plain item[:detail] } if item[:detail]
              end
              draw_badge(item[:badge]) if item[:badge]
            end
            glyph(item[:disabled] ? "lock" : "chevron-down")
            span(class: "bpu-sr") { plain ui_t("accordion.unavailable") } if item[:disabled]
          end
        end
        if item[:disabled]
          # <details> has no disabled state, so an unavailable section is not a control.
          div(class: "bpu-disclosure", data_bpu_disabled: true) do
            div(class: "bpu-disclosure-head", &face)
          end
        else
          details(class: "bpu-disclosure", name: n[:multiple] ? nil : group, open: item[:open]) do
            summary(class: "bpu-disclosure-head", &face)
            div(class: "bpu-disclosure-body") { nodes(item[:children]) }
          end
        end
      end
    end
  end

  register :collapsible, kind: :group, required: {label: :inline_label, children: NAV_BODY},
    optional: BASE.merge(open_label: :inline_label, detail: :text, icon: :icon, badge: BADGE_FACE,
      open: :bool, disabled: :bool, preview: NAV_BODY) do |n|
    face = proc do
      glyph(n[:icon]) if n[:icon]
      span(class: "bpu-disclosure-main") do
        span(class: "bpu-collapsible-face") do
          if n[:open_label] && !n[:disabled]
            span(data_bpu_when: "closed") { inline_text(n[:label], links: false) }
            span(data_bpu_when: "open") { inline_text(n[:open_label], links: false) }
          else
            span { inline_text(n[:label], links: false) }
          end
          small { plain n[:detail] } if n[:detail]
        end
        draw_badge(n[:badge]) if n[:badge]
      end
      glyph(n[:disabled] ? "lock" : "chevrons-up-down")
      span(class: "bpu-sr") { plain ui_t("collapsible.unavailable") } if n[:disabled]
    end
    div(**attrs(n.except(:disabled)), class: "bpu-collapsible") do
      div(class: "bpu-collapsible-preview") { nodes(n[:preview]) } if n[:preview]
      if n[:disabled]
        div(class: "bpu-collapsible-head", data_bpu_disabled: true, &face)
      else
        details(open: n[:open]) do
          summary(class: "bpu-collapsible-head", &face)
          div(class: "bpu-collapsible-body") { nodes(n[:children]) }
        end
      end
    end
  end

  register :breadcrumb, kind: :content,
    required: {items: {list: {data_hooks: :crumb, record: NAV_LINK, optional: INTERACTION.merge(icon: :icon, data: :attrs, current: :bool)}}},
    optional: BASE.merge(label: :text, max: {integer: [2, 12]}) do |n|
    items = n[:items]
    current = items.select { |item| item[:current] }
    nav_fail("breadcrumb.items", "only one item may be current") if current.size > 1
    items = items[0...-1] + [items.last.merge(current: true)] if current.empty? && !items.last.key?(:current)
    limit = n.fetch(:max, 4)
    middle = items.length > limit ? items[1...(items.length - limit + 1)] : []
    crumb = lambda do |item, css|
      if BauplanUI.bound?(item)
        nav_link(item, css)
      else
        span(**attrs(item.slice(:data)), class: css, aria_current: item[:current] ? "page" : nil) do
          glyph(item[:icon]) if item[:icon]
          span(class: "bpu-nav-label") { plain item[:label] }
        end
      end
    end
    nav(**attrs(n), class: "bpu-crumbs", aria_label: n.fetch(:label) { ui_t("breadcrumb.label") }) do
      ol do
        items.each_with_index do |item, i|
          if middle.any? && i == 1
            key = next_id
            hidden_levels = ui_t("breadcrumb.hidden_levels", count: middle.length)
            li do
              button(type: "button", class: "bpu-crumb", popovertarget: key, aria_label: hidden_levels) { glyph("ellipsis") }
              div(id: key, class: "bpu-flyout bpu-crumb-menu", popover: "auto", data_bpu_flyout: true) do
                ol { middle.each { |hidden| li { crumb.call(hidden, "bpu-nav-link") } } }
              end
              glyph("chevron-right")
            end
          end
          next if i.positive? && i <= middle.length
          li do
            crumb.call(item, "bpu-crumb")
            glyph("chevron-right") unless i == items.length - 1
          end
        end
      end
    end
  end

  register :navigation_menu, kind: :group, required: {label: :text, items: {list: {
    record: {label: :text}, optional: INTERACTION.merge(icon: :icon, current: :bool, intro: :text,
      links: {list: {record: NAV_LINK, optional: INTERACTION.merge(detail: :text, icon: :icon, current: :bool)}},
      feature: {record: {title: :text, src: :src}, optional: INTERACTION.merge(detail: :text)})}}},
    optional: BASE do |n|
    list = next_id
    here = n[:items].find { |item| item[:current] || item[:links]&.any? { |link| link[:current] } }
    nav(**attrs(n), class: "bpu-navmenu", aria_label: n[:label]) do
      # Shown only once the items no longer fit. JavaScript then makes the list its popover.
      button(type: "button", class: "bpu-navmenu-toggle", aria_controls: list) do
        glyph("menu")
        span { plain n[:label] }
        small { plain here[:label] } if here
        glyph("chevron-down")
      end
      ul(id: list, class: "bpu-navmenu-list", data_bpu_flyout: true) do
        n[:items].each_with_index do |item, i|
          path = "navigation_menu.items[#{i}]"
          nav_entry(item, path)
          nav_fail(path, "intro and feature require links") if !item[:links] && (item[:intro] || item[:feature])
          nav_bound(item[:feature], "#{path}.feature") if item[:feature]
          li do
            if !item[:links]
              nav_link(item, "bpu-navmenu-top")
            else
              key = next_id
              inside = item[:links].any? { |link| link[:current] }
              button(type: "button", class: "bpu-navmenu-top", popovertarget: key,
                     data_bpu_inside: item[:current] || inside) do
                glyph(item[:icon]) if item[:icon]
                span { plain item[:label] }
                glyph("chevron-down")
              end
              div(id: key, class: "bpu-flyout bpu-navmenu-panel", popover: "auto", data_bpu_flyout: true, data_bpu_feature: !!item[:feature]) do
                if (feature = item[:feature])
                  action_tag(feature, class: "bpu-navmenu-feature") do
                    img(src: feature[:src], alt: "", loading: "lazy")
                    span { strong { plain feature[:title] }; small { plain feature[:detail] } if feature[:detail] }
                  end
                end
                div do
                  p { plain item[:intro] } if item[:intro]
                  ul do
                    item[:links].each do |link|
                      li do
                        action_tag(link, class: "bpu-navmenu-link", aria_current: link[:current] ? "page" : nil) do
                          span(class: "bpu-navmenu-icon") { glyph(link[:icon]) } if link[:icon]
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
    optional: BASE.merge(PAGER_INTERACTION).merge(label: :text, page: {integer: [1, 1_000_000]}, pages: {integer: [1, 1_000_000]},
      previous: :href, next: :href, siblings: {integer: [0, 2]}, summary: :text),
    rules: [{when: {mode: "pages"}, require: %i[page pages], exclude: %i[previous next]},
            {when: {mode: "cursor"}, exclude: %i[page pages href action siblings]}] do |n|
    numbered = n[:mode] == "pages"
    # Rails URL helpers escape the braces, so both spellings are placeholders.
    slot = /\{page\}|%7Bpage%7D/i
    if numbered
      nav_fail("pagination.page", "expected 1 to #{n[:pages]}, got #{n[:page]}") if n[:page] > n[:pages]
      nav_fail("pagination.href", "required in pages mode unless action is set") unless BauplanUI.bound?(n)
      nav_fail("pagination.href", "expected a {page} placeholder, for example ?page={page}") if n[:href] && !n[:href].match?(slot)
    end
    link = ->(page) { n[:href]&.gsub(slot, page.to_s) }
    back = n[:page] - 1 if numbered && n[:page] > 1
    ahead = n[:page] + 1 if numbered && n[:page] < n[:pages]
    shown = []
    if numbered
      reach = n.fetch(:siblings, 1)
      around = ((n[:page] - reach)..(n[:page] + reach)).to_a
      # Keep the control a constant width near either edge.
      around |= (1..(3 + 2 * reach)).to_a if n[:page] <= 2 + reach
      around |= ((n[:pages] - 2 - 2 * reach)..n[:pages]).to_a if n[:page] >= n[:pages] - 1 - reach
      shown = ([1, n[:pages]] | around).select { |i| i.between?(1, n[:pages]) }.sort
      shown = shown.flat_map { |i| shown.include?(i - 2) && !shown.include?(i - 1) ? [i - 1, i] : [i] }
    end
    # Numbers appear only where their widest digits fit; CSS maps the bucket to a container width.
    room = 250 + shown.sum { |i| [42, 20 + 9 * i.to_s.length].max }
    size = room <= 560 ? "sm" : room <= 720 ? "md" : "lg"
    nav(**attrs(n.except(:disabled)), class: "bpu-pages", aria_label: n.fetch(:label) { ui_t("pagination.label") }, data_bpu_room: numbered ? size : nil) do
      p { plain n[:summary] } if n[:summary]
      div(class: "bpu-pages-row") do
        nav_step(n, ui_t("pagination.previous"), "chevron-left", back, back ? link.(back) : n[:previous], "prev")
        if numbered
          ol(class: "bpu-pages-list") do
            shown.each_with_index do |i, at|
              li(class: "bpu-pages-gap") { glyph("ellipsis"); span(class: "bpu-sr") { plain ui_t("pagination.skipped") } } if at.positive? && i > shown[at - 1] + 1
              li do
                nav_page(n, i, link.(i), aria_label: ui_t("pagination.page", page: i), aria_current: i == n[:page] ? "page" : nil) { plain i.to_s }
              end
            end
          end
          span(class: "bpu-pages-compact") { plain ui_t("pagination.position", page: n[:page], total: n[:pages]) }
        end
        nav_step(n, ui_t("pagination.next"), "chevron-right", ahead, ahead ? link.(ahead) : n[:next], "next")
      end
    end
  end

  register :bottom_navigation, kind: :group,
    required: {label: :text, items: {list: {record: {label: :text, icon: :icon}, optional: INTERACTION.merge(badge: :text, current: :bool)}}},
    optional: BASE.merge(mode: %w[page embedded]) do |n|
    n[:items].each_with_index { |item, i| nav_bound(item, "bottom_navigation.items[#{i}]") }
    nav_bar_rules(n[:items], "bottom_navigation.items")
    nav_bar(n[:items], n[:label], n.fetch(:mode, "page"), **attrs(n))
  end

  register :sidebar, kind: :screen,
    required: {label: :text, brand: {record: {title: :text}, optional: INTERACTION.merge(detail: :text, icon: :icon, src: :src)},
      groups: {list: {record: {links: {list: {record: {label: :text}, optional: INTERACTION.merge(icon: :icon, badge: :text, current: :bool, open: :bool, primary: :bool, trailing: {node: %i[action group]},
        links: {list: {record: NAV_LINK, optional: INTERACTION.merge(badge: :text, current: :bool)}})}}}, optional: {label: :text}}},
      children: {slot: %i[layout action control content group media screen], min: 1}},
    optional: BASE.merge(mode: %w[page embedded], content: %w[wide compact], collapsed: :bool, switcher: {node: %i[action group]}, header: {slot: %i[layout action control content group]},
      footer: {slot: %i[layout action control content group]}) do |n|
    page = n.fetch(:mode, "page") == "page"
    panel, main = next_id, next_id
    collapsed = !!n[:collapsed]
    primary = n[:groups].each_with_index.flat_map do |group, g|
      group[:links].each_with_index.filter_map do |item, i|
        next unless item[:primary]
        path = "sidebar.groups[#{g}].links[#{i}].primary"
        nav_fail(path, "requires href or action, not links") if item[:links]
        nav_fail(path, "requires icon") unless item[:icon]
        item
      end
    end
    nav_bar_rules(primary, "sidebar.groups") if primary.any?
    div(**attrs(n), class: "bpu-sidebar", data_bpu_mode: n.fetch(:mode, "page"), data_bpu_content: n.fetch(:content, "wide"), data_bpu_sidebar: true, data_bpu_collapsed: collapsed.to_s) do
      a(href: "##{main}", class: "bpu-sidebar-skip") { plain ui_t("sidebar.skip") } if page
      div(class: "bpu-sidebar-frame") do
        # One element, two presentations: inline when wide, native popover drawer when narrow.
        div(id: panel, class: "bpu-sidebar-panel", popover: "auto") do
          brand = n[:brand]
          mark = proc do
            span(class: "bpu-sidebar-mark") { brand[:src] ? img(src: brand[:src], alt: "") : glyph(brand.fetch(:icon, "box")) }
            span(class: "bpu-nav-label") { strong { plain brand[:title] }; small { plain brand[:detail] } if brand[:detail] }
          end
          BauplanUI.bound?(brand) ? action_tag(brand, class: "bpu-sidebar-brand", &mark) : div(class: "bpu-sidebar-brand", &mark)
          div(class: "bpu-sidebar-switcher") { draw(n[:switcher]) } if n[:switcher]
          nav(aria_label: n[:label]) do
            n[:groups].each_with_index do |group, g|
              heading = next_id if group[:label]
              p(id: heading, class: "bpu-sidebar-heading") { plain group[:label] } if heading
              ul(aria_labelledby: heading) do
                group[:links].each_with_index do |item, i|
                  path = "sidebar.groups[#{g}].links[#{i}]"
                  nav_entry(item, path)
                  nav_fail("#{path}.trailing", "requires href or action, not links") if item[:links] && item[:trailing]
                  li(class: item[:trailing] && "bpu-sidebar-row") do
                    if !item[:links]
                      nav_link(item, "bpu-nav-link", title: collapsed ? item[:label] : nil)
                      # A sibling, so the link and its menu keep separate names and tab stops.
                      div(class: "bpu-sidebar-trailing") { draw(item[:trailing]) } if item[:trailing]
                    else
                      details(open: item[:open] || item[:links].any? { |link| link[:current] }) do
                        summary(class: "bpu-nav-link", title: collapsed ? item[:label] : nil) do
                          glyph(item[:icon]) if item[:icon]
                          span(class: "bpu-nav-label") { plain item[:label] }
                          span(class: "bpu-nav-badge") { plain item[:badge] } if item[:badge]
                          glyph("chevron-right")
                        end
                        ul { item[:links].each { |child| li { nav_link(child, "bpu-nav-link") } } }
                      end
                    end
                  end
                end
              end
            end
          end
          div(class: "bpu-sidebar-foot") { nodes(n[:footer]) } if n[:footer]
        end
        div(class: "bpu-sidebar-main") do
          header(class: "bpu-sidebar-bar") do
            button(type: "button", class: "bpu-sidebar-toggle", data_bpu_toggle: "drawer", popovertarget: panel, aria_label: ui_t("sidebar.open", label: n[:label])) { glyph("menu") }
            button(type: "button", class: "bpu-sidebar-toggle", data_bpu_toggle: "rail", aria_controls: panel, aria_expanded: (!collapsed).to_s,
                   aria_label: n[:label]) { glyph("panel-left") }
            div(class: "bpu-sidebar-header") { nodes(n[:header]) } if n[:header]
          end
          tag(page ? :main : :div, id: main, class: "bpu-sidebar-content", tabindex: page ? -1 : nil) { nodes(n[:children]) }
          nav_bar(primary, ui_t("sidebar.shortcuts", label: n[:label]), n.fetch(:mode, "page")) if primary.any?
        end
      end
    end
  end

  register :tabs, kind: :group, required: {label: :text, items: {list: {
    record: {value: :text, label: :text, children: NAV_BODY}, optional: {icon: :icon, badge: :text, action: :action, disabled: :bool}}}},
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
    div(**attrs(n), class: "bpu-tabs", data_bpu_variant: n.fetch(:variant, "line"), data_bpu_orientation: vertical ? "vertical" : "horizontal") do
      div(role: "tablist", class: "bpu-tabs-list", aria_label: n[:label], aria_orientation: vertical ? "vertical" : nil,
          data_bpu_activation: n.fetch(:activation, "automatic")) do
        items.each_with_index do |item, i|
          on = item[:value] == value
          action_tag(item, role: "tab", id: part_id(keys[i], "tab"), class: "bpu-tab", aria_controls: keys[i], aria_selected: on.to_s,
                 tabindex: on ? 0 : -1, data_bpu_value: item[:value], **nav_param(item, "value", item[:value])) do
            glyph(item[:icon]) if item[:icon]
            span { plain item[:label] }
            span(class: "bpu-nav-badge") { plain item[:badge] } if item[:badge]
          end
        end
      end
      items.each_with_index do |item, i|
        div(role: "tabpanel", id: keys[i], class: "bpu-tabs-panel", aria_labelledby: part_id(keys[i], "tab"), tabindex: 0,
            hidden: item[:value] != value) { nodes(item[:children]) }
      end
    end
  end

  register :carousel, kind: :group, required: {label: :text, slides: {list: {
    record: {children: NAV_BODY}, optional: {label: :text}}}},
    optional: BASE.merge(show: %w[1 2 3], hidden_label: :bool) do |n|
    track = next_id
    total = n[:slides].length
    section(**attrs(n), class: "bpu-carousel", aria_roledescription: ui_t("carousel.roledescription"), aria_label: n[:label],
            data_bpu_show: n.fetch(:show, "1"), data_bpu_i18n: ui_messages("carousel", **CAROUSEL_TEXT)) do
      div(class: "bpu-carousel-head") do
        strong(class: n[:hidden_label] ? "bpu-sr" : nil) { plain n[:label] }
        span(class: "bpu-carousel-count", role: "status") { plain ui_t("carousel.position", index: 1, total: total) }
        [["prev", ui_t("carousel.previous"), "chevron-left"],
         ["next", ui_t("carousel.next"), "chevron-right"]].each do |step, label, icon|
          button(type: "button", class: "bpu-carousel-step", data_bpu_slide: step, aria_controls: track, aria_label: label,
                 disabled: step == "prev" || total == 1) { glyph(icon) }
        end
      end
      div(id: track, class: "bpu-carousel-track", role: "group", tabindex: 0, aria_label: ui_t("carousel.slides", label: n[:label]), data_bpu_track: true) do
        n[:slides].each_with_index do |slide, i|
          name = if slide[:label]
            ui_t("carousel.named_slide", label: slide[:label], index: i + 1, total: total)
          else
            ui_t("carousel.position", index: i + 1, total: total)
          end
          div(class: "bpu-carousel-slide", role: "group", aria_roledescription: ui_t("carousel.slide"),
              aria_label: name) { nodes(slide[:children]) }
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
    div(**attrs(n.except(:disabled)), class: "bpu-resizable", data_bpu_orientation: vertical ? "vertical" : "horizontal", data_bpu_height: n.fetch(:height, vertical ? "md" : nil)) do
      div(class: "bpu-resizable-frame", data_bpu_size: size) do
        div(id: first, class: "bpu-resizable-pane", data_bpu_pane: true) { nodes(n[:first]) }
        div(class: "bpu-resizable-handle", role: "separator", aria_label: n[:label], aria_controls: first,
            aria_orientation: vertical ? "horizontal" : "vertical", aria_valuemin: min, aria_valuemax: max, aria_valuenow: size,
            aria_disabled: n[:disabled] ? "true" : nil, tabindex: n[:disabled] ? nil : 0, data_bpu_initial: size) do
          span { glyph(vertical ? "grip-horizontal" : "grip-vertical") }
        end
        div(class: "bpu-resizable-pane", data_bpu_pane: true) { nodes(n[:second]) }
      end
    end
  end

  register :scroll_area, kind: :group, required: {label: :text, children: NAV_BODY},
    optional: BASE.merge(axis: %w[vertical horizontal both], height: %w[sm md lg], gap: GAP) do |n|
    axis = n.fetch(:axis, "vertical")
    div(**attrs(n), class: "bpu-scrollarea", role: "region", tabindex: 0, aria_label: n[:label], data_bpu_axis: axis,
        data_bpu_height: n.fetch(:height, axis == "horizontal" ? nil : "md")) do
      div(class: "bpu-scrollarea-body", data_gap: n.fetch(:gap, "md")) { nodes(n[:children]) }
    end
  end

  register :direction, kind: :layout, required: {dir: %w[ltr rtl auto], children: NAV_BODY},
    optional: BASE.merge(lang: :text, gap: GAP) do |n|
    div(**attrs(n), class: "bpu-direction bpu-stack", dir: n[:dir], lang: n[:lang], data_gap: n.fetch(:gap, "md")) { nodes(n[:children]) }
  end

  register :aspect_ratio, kind: :media, required: {ratio: %w[1/1 4/3 3/2 16/9 21/9 3/4 9/16], child: {node: %i[media content group layout action control]}},
    optional: BASE.merge(fit: %w[cover contain], caption: :text) do |n|
    figure(**attrs(n), class: "bpu-ratio", data_bpu_ratio: n[:ratio], data_bpu_fit: n.fetch(:fit, "cover")) do
      div(class: "bpu-ratio-box") { draw(n[:child]) }
      figcaption { plain n[:caption] } if n[:caption]
    end
  end
end
