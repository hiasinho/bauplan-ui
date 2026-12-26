# frozen_string_literal: true
require "json"
require "date"

module Timbre
  # Tables, charts and dates. Everything is server rendered; assets/modules/data.js
  # reads its state back from this markup, so Turbo may replace or cache any part.
  DATA_CELL = {node: %i[content action control layout]}.freeze
  DATA_ALIGN = %w[start center end].freeze
  TABLE_PRESENTATION = %w[scroll adaptive].freeze
  TABLE_PRIORITY = %w[primary secondary detail].freeze
  DATE_WEEKDAY = {integer: [0, 6]}.freeze
  DATE_RULES = {min: :date, max: :date, month: :date, mode: %w[single range],
    week_start: %w[sunday monday], disabled_dates: {list: :date}, disabled_weekdays: {list: DATE_WEEKDAY},
    dropdowns: :bool, clearable: :bool, disabled: :bool, name: :text, name_end: :text, value: :date, value_end: :date,
    presets: {list: {record: {label: :text, value: :date}, optional: {end: :date}}}}.freeze

  class View
    # Table, data_table and index accept plain cell arrays and labeled row actions.
    def row_cells(row) = row.is_a?(Hash) ? row[:cells] : row

    def table_row(row, **options)
      action = row if row.is_a?(Hash) && Timbre.bound?(row)
      tr(data_tmb_surface: !!action, **options) { yield row_cells(row), action }
    end

    # One DOM in both layouts. Keep explicit table roles when CSS changes display,
    # and keep repeated visual labels out of both accessible names and text search.
    def table_priorities(n, key)
      columns = n[key]
      unless n[:presentation] == "adaptive"
        i = columns.index { |c| c[:priority] }
        Timbre.fail_at("#{n[:ui]}.#{key}[#{i}].priority", "requires presentation adaptive") if i
        return
      end
      first = columns.index { |c| !c[:hidden] } unless columns.any? { |c| c[:priority] == "primary" }
      columns.map.with_index { |c, i| c.fetch(:priority, i == first ? "primary" : "secondary") }
    end

    def table_label(column)
      span(aria_hidden: "true", data_tmb_cell_label: column[:label]) unless column[:hidden_label]
    end

    # -- dates ---------------------------------------------------------------
    def date_rules!(n)
      ui = n[:ui]
      Timbre.fail_at("#{ui}.max", "must be on or after min") if n[:min] && n[:max] && n[:max] < n[:min]
      if n[:mode] != "range"
        %i[value_end name_end].each { |k| Timbre.fail_at("#{ui}.#{k}", "requires mode range") if n.key?(k) }
      elsif !!n[:name] != !!n[:name_end]
        Timbre.fail_at("#{ui}.#{n[:name] ? :name_end : :name}", "both names required to submit a range")
      elsif n[:value_end] && (!n[:value] || n[:value_end] < n[:value])
        Timbre.fail_at("#{ui}.value_end", "must be on or after value")
      end
    end

    def date_blocked?(n, day)
      iso = day.iso8601
      (n[:min] && iso < n[:min]) || (n[:max] && iso > n[:max]) ||
        n.fetch(:disabled_dates, []).include?(iso) || n.fetch(:disabled_weekdays, []).include?(day.wday) || false
    end

    def date_month(n)
      today = Date.today.iso8601
      shown = n[:month] || n[:value] || [[today, n[:min]].compact.max, n[:max]].compact.min
      Date.iso8601(shown).then { |d| Date.new(d.year, d.month, 1) }
    end

    def calendar_view(n)
      month = date_month(n)
      offset = n[:week_start] == "sunday" ? 0 : 1
      first = month - ((month.wday - offset) % 7)
      from, to = n[:value], n[:value_end]
      range = n[:mode] == "range"
      events = n.fetch(:events, []).group_by { |e| e[:date] }
      days = (0...42).map { |i| first + i }
      inside = days.select { |d| d.month == month.month }
      stop = inside.find { |d| d.iso8601 == from } || inside.find { |d| !date_blocked?(n, d) } || month
      title = month.strftime("%B %Y")
      div(class: "tmb-cal", data_tmb_cal: month.strftime("%Y-%m"), data_tmb_range: range, data_tmb_off: !!n[:disabled],
          data_tmb_min: n[:min], data_tmb_max: n[:max], data_tmb_blocked: n[:disabled_dates]&.join(" "),
          data_tmb_weekdays: n[:disabled_weekdays]&.join(" "),
          data_tmb_events: n[:events] && JSON.generate(n[:events])) do
        div(class: "tmb-cal-head") do
          calendar_step("Previous month", "chevron-left", -1, n[:min] && n[:min] >= month.iso8601)
          if n[:dropdowns]
            low = n[:min] ? n[:min][0, 4].to_i : month.year - 10
            high = n[:max] ? n[:max][0, 4].to_i : month.year + 10
            div(class: "tmb-cal-jump") do
              calendar_jump("Month", "month", (1..12).map { |i| [i, Date::ABBR_MONTHNAMES[i]] }, month.month, n[:disabled])
              calendar_jump("Year", "year", ([low, month.year].min..[high, month.year].max).map { |y| [y, y.to_s] }, month.year, n[:disabled])
            end
          end
          div(class: n[:dropdowns] ? "tmb-sr" : "tmb-cal-title", data_tmb_title: true, aria_live: "polite") { plain title }
          calendar_step("Next month", "chevron-right", 1, n[:max] && n[:max] < (month >> 1).iso8601)
        end
        table(role: "grid", aria_label: title, aria_multiselectable: range ? "true" : nil) do
          thead do
            tr do
              7.times do |i|
                wday = (i + offset) % 7
                th(scope: "col", abbr: Date::DAYNAMES[wday]) { plain Date::ABBR_DAYNAMES[wday][0, 2] }
              end
            end
          end
          tbody do
            days.each_slice(7) do |week|
              tr { week.each { |day| calendar_day(n, day, month, stop, from, to, events[day.iso8601] || []) } }
            end
          end
        end
        if n[:presets] || n[:clearable]
          div(class: "tmb-cal-foot") do
            n.fetch(:presets, []).each do |preset|
              Timbre.fail_at("#{n[:ui]}.presets", "end requires mode range") if preset[:end] && !range
              draw_button(label: preset[:label], size: "sm", variant: "outline", disabled: n[:disabled],
                data: {"tmb-preset" => preset[:value], "tmb-preset-end" => preset[:end]}.compact)
            end
            draw_button(label: "Clear", size: "sm", variant: "ghost", disabled: n[:disabled], data: {"tmb-clear-date" => ""}) if n[:clearable]
          end
        end
        calendar_agenda(n, from, to) if n[:events]
      end
    end

    def calendar_step(label, icon, by, bound)
      button(type: "button", class: "tmb-cal-step", aria_label: label, title: label, data_tmb_step: by,
        aria_disabled: bound ? "true" : nil) { glyph(icon) }
    end

    def calendar_jump(label, part, options, current, disabled)
      div(class: "tmb-input") do
        select(aria_label: label, data_tmb_jump: part, disabled: disabled) do
          options.each { |value, text| option(value: value, selected: value == current) { plain text } }
        end
        glyph("chevron-down")
      end
    end

    def calendar_day(n, day, month, stop, from, to, events)
      iso = day.iso8601
      finish = to || from
      picked = from && iso >= from && iso <= finish
      part = if picked && to && from != to
        iso == from ? "start" : iso == to ? "end" : "middle"
      end
      label = [day.strftime("%A, %B %-d, %Y"), *events.map { |e| e[:label] }].join(", ")
      td(role: "gridcell", aria_selected: picked ? "true" : "false", data_tmb_part: part) do
        button(type: "button", class: "tmb-day", tabindex: day == stop ? 0 : -1, aria_label: label, data_tmb_day: iso,
          data_tmb_out: day.month != month.month, aria_disabled: n[:disabled] || date_blocked?(n, day) ? "true" : nil) do
          span { plain day.day.to_s }
          span(class: "tmb-day-dots") { events.take(3).each { |e| i(data_tone: e.fetch(:tone, "accent")) } }
        end
      end
    end

    def calendar_agenda(n, from, to)
      div(class: "tmb-cal-agenda", aria_live: "polite", data_tmb_agenda: true) do
        chosen = from ? n[:events].select { |e| e[:date].between?(from, to || from) } : []
        if chosen.empty?
          p { plain from ? "Nothing scheduled" : "Select a date to see what is scheduled" }
        else
          ul { chosen.each { |e| li(data_tone: e.fetch(:tone, "accent")) { strong { plain e[:label] }; small { plain e[:detail] } if e[:detail] } } }
        end
      end
    end

    # -- values and axes -----------------------------------------------------
    def data_number(value)
      value = value.to_i if value.is_a?(Float) && value == value.to_i
      whole, decimals = value.to_s.split(".")
      [whole.gsub(/(\d)(?=(\d{3})+\z)/, '\1,'), decimals].compact.join(".")
    end

    def chart_value(n, value, compact: false)
      text = if compact && value.abs >= 1_000
        size, letter = value.abs >= 1_000_000_000 ? [1e9, "B"] : value.abs >= 1_000_000 ? [1e6, "M"] : [1e3, "K"]
        "#{data_number((value / size).round(1))}#{letter}"
      else
        data_number(value.is_a?(Float) ? value.round(4) : value)
      end
      "#{"−" if value.negative?}#{n[:prefix]}#{text.delete_prefix("-")}#{n[:suffix]}"
    end

    def chart_scale(low, high)
      high = low + 1 if high == low
      rough = (high - low) / 4.0
      power = 10.0**Math.log10(rough).floor
      step = [1, 2, 2.5, 5, 10].map { |m| m * power }.find { |s| s >= rough * 0.999 }
      first, last = (low / step).floor, (high / step).ceil
      (first..last).map { |i| (i * step).round(10) }
    end

    def chart_legend(n)
      ul(class: "tmb-viz-legend") do
        n[:series].each_with_index { |s, i| li { chart_key(i); plain s[:name] } }
      end
    end

    def chart_key(index) = span(class: "tmb-viz-key", data_tmb_c: index + 1)

    def chart_data(n)
      details(class: "tmb-viz-data") do
        summary { plain "View data" }
        div(class: "tmb-scroll", role: "region", tabindex: 0, aria_label: "#{n[:label]} data") do
          table do
            thead { tr { th(scope: "col") { plain n.fetch(:axis, "Label") }; n[:series].each { |s| th(scope: "col") { plain s[:name] } } } }
            tbody do
              n[:labels].each_with_index do |label, i|
                tr { th(scope: "row") { plain label }; n[:series].each { |s| td { plain chart_value(n, s[:values][i]) } } }
              end
            end
          end
        end
      end
    end

    def chart_plot(n)
      type, series, count = n.fetch(:type, "bar"), n[:series], n[:labels].size
      stacked = type == "stacked"
      totals = stacked ? n[:labels].each_index.map { |i| series.sum { |s| s[:values][i] } } : series.flat_map { |s| s[:values] }
      low, high = totals.minmax
      low, high = [low, 0].min, [high, 0].max unless type == "line" && n[:zero] == false
      ticks = chart_scale(low, high)
      floor, span_size = ticks.first, ticks.last - ticks.first
      at = ->(v) { (100.0 * (ticks.last - v) / span_size).round(3) }
      band = 100.0 / count
      div(class: "tmb-viz-frame", data_tmb_size: n.fetch(:height, "md")) do
        div(class: "tmb-viz-ticks", aria_hidden: "true") { ticks.reverse_each { |t| span { plain chart_value(n, t, compact: true) } } }
        div(class: "tmb-viz-plot", role: "group", aria_label: "#{n[:label]}, use arrow keys to read values", data_tmb_plot: type) do
          svg(class: "tmb-viz-svg", width: "100%", height: "100%", aria_hidden: "true") do |s|
            ticks.each { |t| s.line(x1: 0, x2: "100%", y1: "#{at[t]}%", y2: "#{at[t]}%", class: t.zero? || t == floor && floor.positive? ? "tmb-viz-base" : "tmb-viz-line") }
            if %w[line area].include?(type)
              s.svg(viewBox: "0 0 100 100", preserveAspectRatio: "none", width: "100%", height: "100%", class: "tmb-viz-svg") do
                series.each_with_index do |one, index|
                  points = one[:values].each_with_index.map { |v, i| [((i + 0.5) * band).round(3), at[v]] }
                  path = +"M#{points.first.join(" ")}"
                  points.each_cons(2) do |(x, y), (xx, yy)|
                    middle = ((x + xx) / 2).round(3)
                    path << " C#{middle} #{y} #{middle} #{yy} #{xx} #{yy}"
                  end
                  s.path(d: "#{path} L#{points.last[0]} #{at[0]} L#{points.first[0]} #{at[0]}Z", class: "tmb-viz-area", data_tmb_c: index + 1) if type == "area"
                  s.path(d: path, class: "tmb-viz-stroke", data_tmb_c: index + 1)
                end
              end
              series.each_with_index do |one, index|
                shown = count == 1 ? 0..0 : (count - 1)..(count - 1)
                shown.each { |i| s.circle(cx: "#{((i + 0.5) * band).round(3)}%", cy: "#{at[one[:values][i]]}%", r: 4.5, class: "tmb-viz-dot", data_tmb_c: index + 1) }
              end
            else
              fill = count <= 4 ? 0.3 : count <= 8 ? 0.56 : 0.7
              group = band * fill
              n[:labels].each_index do |i|
                left = i * band + (band - group) / 2
                running = 0
                visible = series.each_index.reject { |k| series[k][:values][i].zero? }
                series.each_with_index do |one, index|
                  value = one[:values][i]
                  next if value.zero?
                  start = stacked ? running : 0
                  running += value
                  top, bottom = [at[start], at[start + value]].minmax
                  width = stacked ? group : group / series.size
                  x = stacked ? left : left + index * width
                  s.svg(x: "#{x.round(3)}%", y: "#{top}%", width: "#{width.round(3)}%", height: "#{(bottom - top).round(3)}%",
                    class: "tmb-viz-bar", data_tmb_c: index + 1, data_tmb_down: value.negative?, data_tmb_inner: stacked && index != visible.last) do
                    s.rect(width: "100%", height: "100%", rx: stacked && index != visible.last ? 0 : 4)
                  end
                end
              end
            end
          end
          n[:labels].each_with_index do |label, i|
            spoken = series.map { |one| "#{one[:name]} #{chart_value(n, one[:values][i])}" }.join(", ")
            side = i < count / 3.0 - 0.5 ? "start" : i >= count * 2 / 3.0 ? "end" : "center"
            div(class: "tmb-viz-hit", role: "img", tabindex: i.zero? ? 0 : -1, aria_label: "#{label}: #{spoken}", data_tmb_point: true) do
              div(class: "tmb-viz-tip", data_tmb_side: side) do
                strong { plain label }
                series.each_with_index { |one, k| div { chart_key(k); span { plain one[:name] }; b { plain chart_value(n, one[:values][i]) } } }
              end
            end
          end
        end
        step = (count / 12.0).ceil
        div(class: "tmb-viz-labels", aria_hidden: "true", data_tmb_dense: count > 7) do
          n[:labels].each_with_index do |label, i|
            span { bdi { plain label } if (i % step).zero? }
          end
        end
      end
    end

    def chart_rows(n)
      series = n[:series].first
      peak = [series[:values].max, 0].max
      peak = 1 if peak.zero?
      div(class: "tmb-viz-rows", aria_hidden: "true") do
        n[:labels].each_with_index do |label, i|
          div do
            span { plain label }
            svg(width: "100%", height: 14) do |s|
              value = series[:values][i]
              s.svg(width: "#{(100.0 * value / peak).round(3)}%", height: "100%", class: "tmb-viz-bar", data_tmb_c: 1, data_tmb_across: true) do
                s.rect(width: "100%", height: "100%", rx: 4)
              end if value.positive?
            end
            b { plain chart_value(n, series[:values][i]) }
          end
        end
      end
    end

    def chart_donut(n)
      values = n[:series].first[:values]
      total = values.sum.to_f
      offset = 0
      div(class: "tmb-viz-donut", aria_hidden: "true") do
        div do
          svg(viewBox: "0 0 120 120") do |s|
            s.circle(cx: 60, cy: 60, r: 48, class: "tmb-viz-track")
            values.each_with_index do |value, i|
              share = 100 * value / total
              gap = values.count(&:positive?) > 1 ? [0.8, share / 2].min : 0
              s.circle(cx: 60, cy: 60, r: 48, pathLength: 100, class: "tmb-viz-slice", data_tmb_c: i + 1,
                stroke_dasharray: "#{(share - gap).round(3)} #{(100 - share + gap).round(3)}", stroke_dashoffset: (-offset).round(3)) if value.positive?
              offset += share
            end
          end
          p { strong { plain n[:center] || chart_value(n, values.sum, compact: true) }; small { plain n[:series].first[:name] } }
        end
        ul do
          n[:labels].each_with_index do |label, i|
            li { chart_key(i); span { plain label }; b { plain chart_value(n, values[i]) }; small { plain "#{(100 * values[i] / total).round}%" } }
          end
        end
      end
    end
  end

  # Composed cells, native semantics. For sorting and filtering use data_table.
  register :table, kind: :group,
    required: {label: :text, headers: {list: {record: {label: :text}, optional: {align: DATA_ALIGN, hidden_label: :bool, priority: TABLE_PRIORITY}}}},
    optional: BASE.merge(rows: {min: 0, list: {row: DATA_CELL}}, summary: {list: {list: DATA_CELL}}, hidden_label: :bool, note: :text,
      message: :text, striped: :bool, height: %w[sm md lg], row_headers: :bool, presentation: TABLE_PRESENTATION),
    rules: [{columns: :rows}, {columns: :summary}] do |n|
    priorities = table_priorities(n, :headers)
    render_row = lambda do |row|
      table_row(row, role: priorities && "row") do |cells, action|
        cells.each_with_index do |cell, i|
          heading = i.zero? && n[:row_headers] != false
          tag(heading ? :th : :td, scope: heading ? "row" : nil, data_align: n[:headers][i][:align],
            role: priorities && (heading ? "rowheader" : "cell"), data_tmb_priority: priorities&.[](i)) do
            surface_action(action, action[:label]) if action && i.zero?
            table_label(n[:headers][i]) if priorities
            draw(cell)
          end
        end
      end
    end
    div(**attrs(n), class: "tmb-table", data_tmb_striped: n[:striped], data_tmb_presentation: n[:presentation]) do
      div(class: "tmb-scroll", role: "region", tabindex: 0, aria_label: n[:label], data_tmb_size: n[:height]) do
        table(role: priorities && "table") do
          caption(class: n[:hidden_label] ? "tmb-sr" : nil) { plain n[:label] }
          thead(role: priorities && "rowgroup") do
            tr(role: priorities && "row") do
              n[:headers].each { |h| th(scope: "col", role: priorities && "columnheader", data_align: h[:align]) { span(class: h[:hidden_label] ? "tmb-sr" : nil) { plain h[:label] } } }
            end
          end
          tbody(role: priorities && "rowgroup") do
            n.fetch(:rows, []).each(&render_row)
            if n[:rows].to_a.empty?
              tr(role: priorities && "row") { td(role: priorities && "cell", colspan: n[:headers].size) { div(class: "tmb-state") { glyph("folder"); plain n.fetch(:message, "Nothing here yet") } } }
            end
          end
          tfoot(role: priorities && "rowgroup") { n[:summary].each(&render_row) } if n[:summary]
        end
      end
      p(class: "tmb-table-note") { plain n[:note] } if n[:note]
    end
  end

  register :data_table, kind: :group,
    required: {label: :text,
      columns: {list: {record: {key: :text, label: :text}, optional: {type: %w[text number date], align: DATA_ALIGN,
        sortable: :bool, filter: :bool, hidden: :bool, hidden_label: :bool, priority: TABLE_PRIORITY}}},
      rows: {min: 0, list: {row: {record: {value: :string}, optional: {content: DATA_CELL}}}}},
    optional: BASE.merge(page_size: {integer: [1, 200]}, page_sizes: {list: {integer: [1, 200]}}, search: :bool, placeholder: :text,
      sort: :text, direction: %w[asc desc], column_menu: :bool, select_name: :text, row_key: :text,
      actions: ACTIONS, bulk_actions: ACTIONS, message: :text, presentation: TABLE_PRESENTATION),
    rules: [] do |n|
    columns = n[:columns]
    priorities = table_priorities(n, :columns)
    keys = columns.map { |c| c[:key] }
    Timbre.fail_at("data_table.columns", "keys must be unique") unless keys.uniq == keys
    Timbre.fail_at("data_table.columns", "at least one column must be visible") if columns.all? { |c| c[:hidden] }
    %i[sort row_key].each { |k| Timbre.unknown("data_table.#{k}", n[k], keys) if n[k] && !keys.include?(n[k]) }
    Timbre.fail_at("data_table.sort", "column #{n[:sort]} is not sortable") if n[:sort] && columns.find { |c| c[:key] == n[:sort] }[:sortable] == false
    Timbre.fail_at("data_table.row_key", "required with select_name") if n[:select_name] && !n[:row_key]
    Timbre.fail_at("data_table.select_name", "required with bulk_actions") if n[:bulk_actions] && !n[:select_name]
    n[:rows].each_with_index do |row, i|
      path = "data_table.rows[#{i}]"
      path += ".cells" if row.is_a?(Hash)
      cells = row_cells(row)
      Timbre.fail_at(path, "expected #{columns.size} cells") unless cells.size == columns.size
      cells.each_with_index do |cell, j|
        next if cell[:value].empty?
        good = case columns[j][:type]
        when "number" then cell[:value].match?(/\A-?\d+(\.\d+)?\z/)
        when "date" then cell[:value].match?(/\A\d{4}-\d{2}-\d{2}\z/) && Date.valid_date?(*cell[:value].split("-").map(&:to_i))
        else true
        end
        Timbre.fail_at("#{path}[#{j}].value", "expected a plain #{columns[j][:type]}, got #{cell[:value].inspect}") unless good
      end
    end
    size = n.fetch(:page_size, 10)
    sizes = [*n.fetch(:page_sizes, [5, 10, 25, 50]), size].uniq.sort
    align = ->(c) { c.fetch(:align, c[:type] == "number" ? "end" : "start") }
    base = n.fetch(:id) { next_id }
    pick = lambda do |label, **options|
      label(class: "tmb-choice") do
        input(type: "checkbox", autocomplete: "off", **options)
        span(class: "tmb-indicator") { glyph("check") }
        span(class: "tmb-sr") { plain label }
      end
    end
    div(**attrs(n), id: base, class: "tmb-table tmb-data", data_tmb_data: 1, data_tmb_presentation: n[:presentation]) do
      div(class: "tmb-data-bar", data_tmb_live: true, hidden: true) do
        if n[:search] != false
          draw_field(label: "Search #{n[:label]}", hidden_label: true, type: "search", icon: "search", autocomplete: "off",
            placeholder: n.fetch(:placeholder, "Search…"), id: part_id(base, "search"), data: {"tmb-search" => ""})
        end
        columns.each_with_index do |c, i|
          next unless c[:filter]
          values = n[:rows].map { |r| row_cells(r)[i][:value] }.reject(&:empty?).uniq.sort
          draw_select(label: "Filter by #{c[:label]}", hidden_label: true, id: part_id(base, "filter-#{i}"), data: {"tmb-filter" => i.to_s},
            options: {"" => "#{c[:label]}: Any"}.merge(values.to_h { |v| [v, v] }))
        end
        draw_button(label: "Reset", variant: "ghost", icon: "x", data: {"tmb-reset" => ""})
        div(class: "tmb-data-end") do
          if n[:column_menu]
            button(type: "button", class: "tmb-btn", data_variant: "outline", popovertarget: part_id(base, "columns")) do
              span(class: "tmb-btn-body") { glyph("sliders-horizontal"); plain "Columns" }
            end
            div(id: part_id(base, "columns"), popover: "auto", class: "tmb-pop tmb-pop-menu", role: "group", aria_label: "Visible columns", data_tmb_pop: "end") do
              columns.each_with_index do |c, i|
                label(class: "tmb-choice") do
                  input(type: "checkbox", checked: !c[:hidden], autocomplete: "off", data_tmb_column: i)
                  span(class: "tmb-indicator") { glyph("check") }
                  span { plain c[:label] }
                end
              end
            end
          end
          nodes(n[:actions]) if n[:actions]
        end
      end
      if n[:bulk_actions]
        div(class: "tmb-data-bulk", data_tmb_bulk: true, hidden: true, role: "group", aria_label: "Selected rows") do
          span(data_tmb_selected: true) { plain "0 selected" }
          nodes(n[:bulk_actions])
        end
      end
      div(class: "tmb-scroll", role: "region", tabindex: 0, aria_label: n[:label]) do
        table(role: priorities && "table") do
          caption(class: "tmb-sr") { plain n[:label] }
          thead(role: priorities && "rowgroup") do
            tr(role: priorities && "row") do
              th(scope: "col", role: priorities && "columnheader", class: "tmb-data-pick") { pick.call("Select all rows on this page", data_tmb_all: true) } if n[:select_name]
              columns.each_with_index do |c, i|
                sorted = c[:key] == n[:sort] ? (n[:direction] == "desc" ? "descending" : "ascending") : nil
                th(scope: "col", role: priorities && "columnheader", data_align: align[c], data_tmb_col: i, data_tmb_type: c.fetch(:type, "text"), aria_sort: sorted, hidden: c[:hidden]) do
                  if c[:sortable] == false || c[:hidden_label]
                    span(class: c[:hidden_label] ? "tmb-sr" : nil) { plain c[:label] }
                  else
                    button(type: "button", class: "tmb-data-sort", data_tmb_sort: i) do
                      plain c[:label]
                      glyph("arrow-up-down"); glyph("arrow-up"); glyph("arrow-down")
                    end
                  end
                end
              end
            end
          end
          tbody(data_tmb_rows: true, role: priorities && "rowgroup") do
            first_column = columns.index { |c| !c[:hidden] } unless n[:select_name]
            n[:rows].each_with_index do |row, index|
              table_row(row, data_tmb_index: index, role: priorities && "row") do |cells, action|
                if n[:select_name]
                  value = cells[keys.index(n[:row_key])][:value]
                  td(class: "tmb-data-pick", role: priorities && "cell") do
                    surface_action(action, action[:label]) if action
                    pick.call("Select #{value}", name: n[:select_name], value: value, data_tmb_pick: true)
                  end
                end
                cells.each_with_index do |cell, i|
                  c = columns[i]
                  td(data_align: align[c], data_tmb_col: i, data_tmb_value: cell[:value], hidden: c[:hidden],
                    role: priorities && "cell", data_tmb_priority: priorities&.[](i)) do
                    surface_action(action, action[:label]) if action && i == first_column
                    table_label(c) if priorities
                    if cell[:content]
                      draw(cell[:content])
                    elsif cell[:value].empty?
                      span(class: "tmb-data-blank") { span(aria_hidden: "true") { plain "—" }; span(class: "tmb-sr") { plain "No value" } }
                    elsif c[:type] == "number"
                      plain data_number(cell[:value])
                    elsif c[:type] == "date"
                      time(datetime: cell[:value]) { plain Date.iso8601(cell[:value]).strftime("%b %-d, %Y") }
                    else
                      plain cell[:value]
                    end
                  end
                end
              end
            end
          end
        end
        div(class: "tmb-state", hidden: !n[:rows].empty?, data_tmb_none: true) { glyph("search"); plain n.fetch(:message, n[:rows].empty? ? "No records yet" : "No rows match these filters") }
      end
      div(class: "tmb-data-foot", data_tmb_live: true, hidden: true) do
        span(role: "status", data_tmb_status: true)
        div(class: "tmb-data-end") do
          draw_select(label: "Rows per page", hidden_label: true, id: part_id(base, "size"), value: size.to_s, data: {"tmb-size" => ""},
            options: sizes.to_h { |s| [s.to_s, "#{s} per page"] })
          span(data_tmb_pages: true, class: "tmb-data-pages")
          div(class: "tmb-data-steps") do
            draw_button(label: "Previous page", icon: "chevron-left", icon_only: true, size: "sm", data: {"tmb-page" => "-1"})
            draw_button(label: "Next page", icon: "chevron-right", icon_only: true, size: "sm", data: {"tmb-page" => "1"})
          end
        end
      end
    end
  end

  register :chart, kind: :content,
    required: {label: :text, labels: :labels, series: {list: {record: {name: :text, values: {list: :number}}}}},
    optional: BASE.merge(type: %w[bar stacked line area horizontal donut], description: :text, hidden_label: :bool, axis: :text,
      prefix: :string, suffix: :string, height: %w[sm md lg], center: :text, zero: :bool) do |n|
    type, size = n.fetch(:type, "bar"), n[:labels].size
    n[:series].each_with_index do |s, i|
      Timbre.fail_at("chart.series[#{i}].values", "expected #{size} numbers, got #{s[:values].size}") unless s[:values].size == size
      Timbre.fail_at("chart.series[#{i}].values", "#{type} charts cannot show negative values") if %w[stacked horizontal donut].include?(type) && s[:values].any?(&:negative?)
    end
    Timbre.fail_at("chart.series", "use at most 5 series; group the rest or split the chart") if n[:series].size > 5
    if %w[horizontal donut].include?(type)
      Timbre.fail_at("chart.series", "#{type} takes exactly one series") unless n[:series].one?
      Timbre.fail_at("chart.labels", "a donut takes at most 5 parts; group the rest or use horizontal") if type == "donut" && size > 5
      Timbre.fail_at("chart.series[0].values", "a donut needs a total above zero") if type == "donut" && !n[:series].first[:values].sum.positive?
    end
    figure(**attrs(n), class: "tmb-viz") do
      figcaption(class: "tmb-viz-head") do
        div(class: n[:hidden_label] ? "tmb-sr" : nil) do
          strong { plain n[:label] }
          small { plain n[:description] } if n[:description]
        end
        chart_legend(n) if n[:series].size > 1
      end
      case type
      when "horizontal" then chart_rows(n)
      when "donut" then chart_donut(n)
      else chart_plot(n)
      end
      chart_data(n)
    end
  end

  register :calendar, kind: :control, required: {label: :text},
    optional: BASE.merge(DATE_RULES).merge(events: {list: {record: {date: :date, label: :text}, optional: {detail: :text, tone: TONES}}}) do |n|
    date_rules!(n)
    div(**attrs(n.except(:name, :disabled)), role: "group", aria_label: n[:label], class: "tmb-calendar", data_tmb_dates: true) do
      input(type: "hidden", name: n[:name], value: n[:value], disabled: n[:disabled], data_tmb_date: "start", data_tmb_initial: n[:value].to_s, autocomplete: "off")
      input(type: "hidden", name: n[:name_end], value: n[:value_end], disabled: n[:disabled], data_tmb_date: "end", data_tmb_initial: n[:value_end].to_s, autocomplete: "off") if n[:mode] == "range"
      calendar_view(n)
    end
  end

  register :date_picker, kind: :control, required: {label: :text},
    optional: BASE.merge(DATE_RULES).merge(hint: :text, error: :text, required: :bool, hidden_label: :bool) do |n|
    date_rules!(n)
    key = n.fetch(:id) { next_id }
    range = n[:mode] == "range"
    help = n[:error] || n[:hint]
    shared = {type: "date", min: n[:min], max: n[:max], required: n[:required], disabled: n[:disabled],
              aria_invalid: n[:error] ? "true" : nil, aria_describedby: help ? part_id(key, "help") : nil}
    div(**attrs(n.slice(:data, :aria)), class: "tmb-field tmb-picker", role: range || n[:aria] ? "group" : nil,
      aria_labelledby: range ? part_id(key, "label") : nil, data_tmb_dates: true) do
      label(for: key, id: part_id(key, "label"), class: n[:hidden_label] ? "tmb-sr" : nil) { plain n[:label] }
      div(class: "tmb-input", data_tmb_range: range) do
        input(**shared, id: key, name: n[:name], value: n[:value], data_tmb_date: "start", aria_label: range ? "#{n[:label]}, start" : nil)
        if range
          glyph("arrow-right")
          input(**shared, id: part_id(key, "end"), name: n[:name_end], value: n[:value_end], data_tmb_date: "end", aria_label: "#{n[:label]}, end")
        end
        button(type: "button", class: "tmb-picker-open", popovertarget: part_id(key, "calendar"), disabled: n[:disabled],
          aria_label: "Choose #{n[:label]} from calendar", title: "Open calendar") { glyph("calendar") }
      end
      span(id: part_id(key, "help"), data_error: !!n[:error]) { plain help } if help
      div(id: part_id(key, "calendar"), popover: "auto", class: "tmb-pop", role: "dialog", aria_label: "Choose #{n[:label]}", data_tmb_pop: "start") { calendar_view(n) }
    end
  end
end
