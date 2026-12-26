# frozen_string_literal: true

module BauplanUI
  REGION = {slot: %i[layout action control content group media screen], min: 1}.freeze
  PANEL_CONTENT = BODY.merge(min: 1).freeze

  # Slots have an explicit reading order. Neither a container transition nor
  # the selected ratio reorders the DOM, moves focus or clones a control.
  class View
    def workspace_region(items)
      div(class: 'bpu-stack bpu-region', data_gap: 'lg') { nodes(items) }
    end

    def workspace_columns(first, second, ratio, gap)
      div(class: 'bpu-regions', data_ratio: ratio, data_gap: gap) do
        workspace_region(first)
        workspace_region(second)
      end
    end
  end

  register :columns, kind: :group, required: {first: PANEL_CONTENT, second: PANEL_CONTENT},
    optional: BASE.merge(ratio: %w[1:1 2:1 1:2], gap: GAP) do |n|
    div(**attrs(n), class: 'bpu-columns') do
      workspace_columns(n[:first], n[:second], n.fetch(:ratio, '1:1'), n.fetch(:gap, 'lg'))
    end
  end

  register :page, kind: :screen, required: {main: REGION},
    optional: BASE.merge(width: MEASURES, padding: GAP, header: BODY, aside: PANEL_CONTENT, footer: BODY) do |n|
    div(**attrs(n), class: 'bpu-page-body bpu-stack', data_gap: 'xl',
        data_bpu_width: n.fetch(:width, 'wide'), data_bpu_padding: n.fetch(:padding, 'none')) do
      workspace_region(n[:header]) if n[:header]&.any?
      if n[:aside]&.any?
        workspace_columns(n[:main], n[:aside], '2:1', 'xl')
      else
        workspace_region(n[:main])
      end
      workspace_region(n[:footer]) if n[:footer]&.any?
    end
  end

  register :page_header, kind: :group, required: {title: :text},
    optional: BASE.merge(description: :text, actions: ACTIONS) do |n|
    div(**attrs(n), class: 'bpu-page-header bpu-split', data_gap: 'lg') do
      div(class: 'bpu-stack', data_gap: 'xs') do
        h1(class: 'bpu-text', data_role: 'title') { plain n[:title] }
        draw_text(text: n[:description], role: 'muted') if n[:description]
      end
      div(class: 'bpu-cluster', data_gap: 'sm') { nodes(n[:actions]) } if n[:actions]&.any?
    end
  end

  register :settings_layout, kind: :group,
    required: {rows: {list: {record: {title: :text, children: PANEL_CONTENT}, optional: {description: :text}}}},
    optional: BASE.merge(footer: ACTIONS) do |n|
    div(**attrs(n), class: 'bpu-settings-layout') do
      n[:rows].each do |row|
        div(class: 'bpu-setting') do
          div(class: 'bpu-stack', data_gap: 'xs') do
            draw_text(text: row[:title], role: 'heading')
            draw_text(text: row[:description], role: 'muted') if row[:description]
          end
          workspace_region(row[:children])
        end
      end
      div(class: 'bpu-cluster', data_justify: 'end', data_gap: 'sm') { nodes(n[:footer]) } if n[:footer]&.any?
    end
  end

  # Master/detail and shell are ordinary recipes, not parallel renderers.
  compose :master_detail, kind: :group, required_slots: {master: BODY[:slot], detail: BODY[:slot]} do |n|
    {ui: :columns, ratio: '1:2', first: n[:master], second: n[:detail]}
  end

  %i[filter_bar action_bar].each do |name|
    primary = name == :filter_bar ? :filters : :actions
    register name, kind: :group, required: {label: :text, primary => ACTIONS.merge(min: 1)},
      optional: BASE.merge(secondary: ACTIONS) do |n|
      div(**attrs(n), role: 'group', aria_label: n[:label], class: 'bpu-work-bar bpu-split', data_bpu_bar: name.to_s) do
        div(class: 'bpu-cluster', data_gap: 'sm') { nodes(n[primary]) }
        if n[:secondary]&.any?
          div(class: 'bpu-cluster', data_gap: 'sm') { nodes(n[:secondary]) }
        end
      end
    end
  end

  sidebar = registry.fetch('sidebar')
  compose :app_shell, kind: :screen,
    required: sidebar[:required].except(:children).merge(main: REGION),
    optional: sidebar[:optional].except(*BASE.keys).merge(width: MEASURES, aside: PANEL_CONTENT) do |n|
    page = n.slice(:main, :aside, :width).merge(ui: :page)
    n.except(:main, :aside, :width).merge(ui: :sidebar, children: [page])
  end
end
