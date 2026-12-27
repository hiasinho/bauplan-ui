# frozen_string_literal: true
require "json"
require "date"

module BauplanUI
  # Tables, charts and dates. Everything is server rendered; assets/modules/data.js
  # reads its state back from this markup, so Turbo may replace or cache any part.
  DATA_CELL = {node: %i[content action control layout]}.freeze
  DATA_ALIGN = %w[start center end].freeze
  TABLE_PRESENTATION = %w[scroll adaptive].freeze
  TABLE_PRIORITY = %w[primary secondary detail].freeze
  DATE_WEEKDAY = {integer: [0, 6]}.freeze
  DATE_RULES = {min: :date, max: :date, month: :date, mode: %w[single range],
    week_start: %w[sunday monday], disabled_dates: {list: :date, min: 0}, disabled_weekdays: {list: DATE_WEEKDAY, min: 0},
    dropdowns: :bool, clearable: :bool, disabled: :bool, name: :text, name_end: :text, value: :date, value_end: :date,
    presets: {min: 0, list: {record: {label: :text, value: :date}, optional: {end: :date}}}}.freeze
  # Templates data.js fills in after the first render. Its English fallbacks match these.
  DATA_TABLE_MESSAGES = ENGLISH.fetch(:data_table).slice(*%i[status status_filtered pages selected]).freeze
  CALENDAR_MESSAGES = ENGLISH.fetch(:calendar).slice(*%i[title day nothing_scheduled select_date unavailable end_before_start]).freeze

  class View
    # Table, data_table and index accept plain cell arrays and labeled row actions.
    def row_cells(row) = row.is_a?(Hash) ? row[:cells] : row

    def table_row(row, **options)
      action = row if row.is_a?(Hash) && BauplanUI.bound?(row)
      tr(data_bpu_surface: !!action, **options) { yield row_cells(row), action }
    end

    # One DOM in both layouts. Keep explicit table roles when CSS changes display,
    # and keep repeated visual labels out of both accessible names and text search.
    def table_priorities(n, key)
      columns = n[key]
      unless n[:presentation] == "adaptive"
        i = columns.index { |c| c[:priority] }
        BauplanUI.fail_at("#{n[:ui]}.#{key}[#{i}].priority", "requires presentation adaptive") if i
        return
      end
      first = columns.index { |c| !c[:hidden] } unless columns.any? { |c| c[:priority] == "primary" }
      columns.map.with_index { |c, i| c.fetch(:priority, i == first ? "primary" : "secondary") }
    end

    def table_label(column)
      span(aria_hidden: "true", data_bpu_cell_label: column[:label]) unless column[:hidden_label]
    end

    # -- dates ---------------------------------------------------------------
    # Name lists in the shape of Date::MONTHNAMES. bauplan_ui.calendar.KEY wins over
    # Rails' own date.KEY; an incomplete list falls back whole.
    def date_names(key, default, rails: key)
      (@date_names ||= {})[key] ||= [ui_translation("calendar.#{key}"), rails_date_names(rails)].find do |names|
        names.is_a?(Array) && names.size == default.size &&
          names.last(default.compact.size).all? { |name| name.is_a?(String) && !name.strip.empty? }
      end || default
    end

    # The same guard as ui_translation, for lists outside the bauplan_ui scope.
    def rails_date_names(key)
      return unless key && defined?(::I18n)
      return if ::I18n.enforce_available_locales && !::I18n.available_locales.include?(::I18n.locale)
      ::I18n.t("date.#{key}", default: nil)
    end

    def month_names = date_names(:month_names, Date::MONTHNAMES)
    def abbr_month_names = date_names(:abbr_month_names, Date::ABBR_MONTHNAMES)
    def day_names = date_names(:day_names, Date::DAYNAMES)
    # Some languages inflect a month beside a day but not in a heading.
    def title_month_names = date_names(:title_month_names, month_names, rails: :standalone_month_names)

    # Two characters, unless that makes weekdays indistinguishable.
    def short_day_names
      abbr = date_names(:abbr_day_names, Date::ABBR_DAYNAMES)
      short = abbr.map { |name| name.grapheme_clusters.first(2).join }
      date_names(:short_day_names, short.uniq.size == 7 ? short : abbr, rails: nil)
    end

    # The names data.js needs to repaint a month; English is built in there.
    def calendar_names
      names = {months: month_names.last(12), titles: title_month_names.last(12), days: day_names}
      JSON.generate(names) unless names == {months: Date::MONTHNAMES.last(12), titles: Date::MONTHNAMES.last(12), days: Date::DAYNAMES}
    end

    def calendar_t(key, **values) = ui_t("calendar.#{key}", **values)

    def date_rules!(n)
      ui = n[:ui]
      BauplanUI.fail_at("#{ui}.max", "must be on or after min") if n[:min] && n[:max] && n[:max] < n[:min]
      if n[:mode] != "range"
        %i[value_end name_end].each { |k| BauplanUI.fail_at("#{ui}.#{k}", "requires mode range") if n.key?(k) }
      elsif !!n[:name] != !!n[:name_end]
        BauplanUI.fail_at("#{ui}.#{n[:name] ? :name_end : :name}", "both names required to submit a range")
      elsif n[:value_end] && (!n[:value] || n[:value_end] < n[:value])
        BauplanUI.fail_at("#{ui}.value_end", "must be on or after value")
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
      title = calendar_t(:title, month: title_month_names[month.month], year: month.year)
      div(class: "bpu-cal", data_bpu_cal: month.strftime("%Y-%m"), data_bpu_range: range, data_bpu_off: !!n[:disabled],
          data_bpu_min: n[:min], data_bpu_max: n[:max], data_bpu_blocked: n[:disabled_dates]&.join(" "),
          data_bpu_weekdays: n[:disabled_weekdays]&.join(" "),
          data_bpu_events: n[:events] && JSON.generate(n[:events]),
          data_bpu_i18n: ui_messages("calendar", **CALENDAR_MESSAGES), data_bpu_names: calendar_names) do
        div(class: "bpu-cal-head") do
          calendar_step(ui_t("calendar.previous_month"), "chevron-left", -1, n[:min] && n[:min] >= month.iso8601)
          if n[:dropdowns]
            low = n[:min] ? n[:min][0, 4].to_i : month.year - 10
            high = n[:max] ? n[:max][0, 4].to_i : month.year + 10
            div(class: "bpu-cal-jump") do
              calendar_jump(ui_t("calendar.month"), "month", (1..12).map { |i| [i, abbr_month_names[i]] }, month.month, n[:disabled])
              calendar_jump(ui_t("calendar.year"), "year", ([low, month.year].min..[high, month.year].max).map { |y| [y, y.to_s] }, month.year, n[:disabled])
            end
          end
          div(class: n[:dropdowns] ? "bpu-sr" : "bpu-cal-title", data_bpu_title: true, aria_live: "polite") { plain title }
          calendar_step(ui_t("calendar.next_month"), "chevron-right", 1, n[:max] && n[:max] < (month >> 1).iso8601)
        end
        table(role: "grid", aria_label: title, aria_multiselectable: range ? "true" : nil) do
          thead do
            tr do
              7.times do |i|
                wday = (i + offset) % 7
                th(scope: "col", abbr: day_names[wday]) { plain short_day_names[wday] }
              end
            end
          end
          tbody do
            days.each_slice(7) do |week|
              tr { week.each { |day| calendar_day(n, day, month, stop, from, to, events[day.iso8601] || []) } }
            end
          end
        end
        if n[:presets]&.any? || n[:clearable]
          div(class: "bpu-cal-foot") do
            n.fetch(:presets, []).each do |preset|
              BauplanUI.fail_at("#{n[:ui]}.presets", "end requires mode range") if preset[:end] && !range
              draw_button(label: preset[:label], size: "sm", variant: "outline", disabled: n[:disabled],
                data: {"bpu-preset" => preset[:value], "bpu-preset-end" => preset[:end]}.compact)
            end
            draw_button(label: ui_t("calendar.clear"), size: "sm", variant: "ghost", disabled: n[:disabled], data: {"bpu-clear-date" => ""}) if n[:clearable]
          end
        end
        calendar_agenda(n, from, to) if n[:events]&.any?
      end
    end

    def calendar_step(label, icon, by, bound)
      button(type: "button", class: "bpu-cal-step", aria_label: label, title: label, data_bpu_step: by,
        aria_disabled: bound ? "true" : nil) { glyph(icon) }
    end

    def calendar_jump(label, part, options, current, disabled)
      div(class: "bpu-input") do
        select(aria_label: label, data_bpu_jump: part, disabled: disabled) do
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
      spoken = calendar_t(:day, weekday: day_names[day.wday], month: month_names[day.month], day: day.day, year: day.year)
      label = [spoken, *events.map { |e| e[:label] }].join(", ")
      td(role: "gridcell", aria_selected: picked ? "true" : "false", data_bpu_part: part) do
        button(type: "button", class: "bpu-day", tabindex: day == stop ? 0 : -1, aria_label: label, data_bpu_day: iso,
          data_bpu_out: day.month != month.month, aria_disabled: n[:disabled] || date_blocked?(n, day) ? "true" : nil) do
          span { plain day.day.to_s }
          span(class: "bpu-day-dots") { events.take(3).each { |e| i(data_tone: e.fetch(:tone, "accent")) } }
        end
      end
    end

    def calendar_agenda(n, from, to)
      div(class: "bpu-cal-agenda", aria_live: "polite", data_bpu_agenda: true) do
        chosen = from ? n[:events].select { |e| e[:date].between?(from, to || from) } : []
        if chosen.empty?
          p { plain calendar_t(from ? :nothing_scheduled : :select_date) }
        else
          ul { chosen.each { |e| li(data_tone: e.fetch(:tone, "accent")) { strong { plain e[:label] }; small { plain e[:detail] } if e[:detail] } } }
        end
      end
    end

    # -- values and axes -----------------------------------------------------
    def data_number(value)
      value = value.to_i if value.is_a?(Float) && value == value.to_i
      whole, decimals = value.to_s.split(".")
      @number_marks ||= [ui_t("number.delimiter"), ui_t("number.separator")]
      delimiter, separator = @number_marks
      [whole.gsub(/\d(?=(\d{3})+\z)/) { |digit| "#{digit}#{delimiter}" }, decimals].compact.join(separator)
    end

    def chart_value(n, value, compact: false)
      text = if compact && value.abs >= 1_000
        size, unit = if value.abs >= 1_000_000_000 then [1e9, "billions"]
        elsif value.abs >= 1_000_000 then [1e6, "millions"]
        else [1e3, "thousands"]
        end
        ui_t("chart.#{unit}", number: data_number((value / size).round(1)).delete_prefix("-"))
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
      ul(class: "bpu-viz-legend") do
        n[:series].each_with_index { |s, i| li { chart_key(i); plain s[:name] } }
      end
    end

    def chart_key(index) = span(class: "bpu-viz-key", data_bpu_c: index + 1)

    def chart_data(n)
      details(class: "bpu-viz-data") do
        summary { plain ui_t("chart.view_data") }
        div(class: "bpu-scroll", role: "region", tabindex: 0, aria_label: ui_t("chart.data", label: n[:label])) do
          table do
            thead { tr { th(scope: "col") { plain n.fetch(:axis) { ui_t("chart.axis") } }; n[:series].each { |s| th(scope: "col") { plain s[:name] } } } }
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
      div(class: "bpu-viz-frame", data_bpu_size: n.fetch(:height, "md")) do
        div(class: "bpu-viz-ticks", aria_hidden: "true") { ticks.reverse_each { |t| span { plain chart_value(n, t, compact: true) } } }
        div(class: "bpu-viz-plot", role: "group", aria_label: ui_t("chart.plot", label: n[:label]), data_bpu_plot: type) do
          svg(class: "bpu-viz-svg", width: "100%", height: "100%", aria_hidden: "true") do |s|
            ticks.each { |t| s.line(x1: 0, x2: "100%", y1: "#{at[t]}%", y2: "#{at[t]}%", class: t.zero? || t == floor && floor.positive? ? "bpu-viz-base" : "bpu-viz-line") }
            if %w[line area].include?(type)
              s.svg(viewBox: "0 0 100 100", preserveAspectRatio: "none", width: "100%", height: "100%", class: "bpu-viz-svg") do
                series.each_with_index do |one, index|
                  points = one[:values].each_with_index.map { |v, i| [((i + 0.5) * band).round(3), at[v]] }
                  path = +"M#{points.first.join(" ")}"
                  points.each_cons(2) do |(x, y), (xx, yy)|
                    middle = ((x + xx) / 2).round(3)
                    path << " C#{middle} #{y} #{middle} #{yy} #{xx} #{yy}"
                  end
                  s.path(d: "#{path} L#{points.last[0]} #{at[0]} L#{points.first[0]} #{at[0]}Z", class: "bpu-viz-area", data_bpu_c: index + 1) if type == "area"
                  s.path(d: path, class: "bpu-viz-stroke", data_bpu_c: index + 1)
                end
              end
              series.each_with_index do |one, index|
                shown = count == 1 ? 0..0 : (count - 1)..(count - 1)
                shown.each { |i| s.circle(cx: "#{((i + 0.5) * band).round(3)}%", cy: "#{at[one[:values][i]]}%", r: 4.5, class: "bpu-viz-dot", data_bpu_c: index + 1) }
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
                    class: "bpu-viz-bar", data_bpu_c: index + 1, data_bpu_down: value.negative?, data_bpu_inner: stacked && index != visible.last) do
                    s.rect(width: "100%", height: "100%", rx: stacked && index != visible.last ? 0 : 4)
                  end
                end
              end
            end
          end
          n[:labels].each_with_index do |label, i|
            spoken = series.map { |one| "#{one[:name]} #{chart_value(n, one[:values][i])}" }.join(", ")
            side = i < count / 3.0 - 0.5 ? "start" : i >= count * 2 / 3.0 ? "end" : "center"
            div(class: "bpu-viz-hit", role: "img", tabindex: i.zero? ? 0 : -1, aria_label: "#{label}: #{spoken}", data_bpu_point: true) do
              div(class: "bpu-viz-tip", data_bpu_side: side) do
                strong { plain label }
                series.each_with_index { |one, k| div { chart_key(k); span { plain one[:name] }; b { plain chart_value(n, one[:values][i]) } } }
              end
            end
          end
        end
        step = (count / 12.0).ceil
        div(class: "bpu-viz-labels", aria_hidden: "true", data_bpu_dense: count > 7) do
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
      div(class: "bpu-viz-rows", aria_hidden: "true") do
        n[:labels].each_with_index do |label, i|
          div do
            span { plain label }
            svg(width: "100%", height: 14) do |s|
              value = series[:values][i]
              s.svg(width: "#{(100.0 * value / peak).round(3)}%", height: "100%", class: "bpu-viz-bar", data_bpu_c: 1, data_bpu_across: true) do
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
      div(class: "bpu-viz-donut", aria_hidden: "true") do
        div do
          svg(viewBox: "0 0 120 120") do |s|
            s.circle(cx: 60, cy: 60, r: 48, class: "bpu-viz-track")
            values.each_with_index do |value, i|
              share = 100 * value / total
              gap = values.count(&:positive?) > 1 ? [0.8, share / 2].min : 0
              s.circle(cx: 60, cy: 60, r: 48, pathLength: 100, class: "bpu-viz-slice", data_bpu_c: i + 1,
                stroke_dasharray: "#{(share - gap).round(3)} #{(100 - share + gap).round(3)}", stroke_dashoffset: (-offset).round(3)) if value.positive?
              offset += share
            end
          end
          p { strong { plain n[:center] || chart_value(n, values.sum, compact: true) }; small { plain n[:series].first[:name] } }
        end
        ul do
          n[:labels].each_with_index do |label, i|
            li { chart_key(i); span { plain label }; b { plain chart_value(n, values[i]) }; small { plain ui_t("chart.percent", number: (100 * values[i] / total).round) } }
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
            role: priorities && (heading ? "rowheader" : "cell"), data_bpu_priority: priorities&.[](i)) do
            surface_action(action, action[:label]) if action && i.zero?
            table_label(n[:headers][i]) if priorities
            draw(cell)
          end
        end
      end
    end
    div(**attrs(n), class: "bpu-table", data_bpu_striped: n[:striped], data_bpu_presentation: n[:presentation]) do
      div(class: "bpu-scroll", role: "region", tabindex: 0, aria_label: n[:label], data_bpu_size: n[:height]) do
        table(role: priorities && "table") do
          caption(class: n[:hidden_label] ? "bpu-sr" : nil) { plain n[:label] }
          thead(role: priorities && "rowgroup") do
            tr(role: priorities && "row") do
              n[:headers].each { |h| th(scope: "col", role: priorities && "columnheader", data_align: h[:align]) { span(class: h[:hidden_label] ? "bpu-sr" : nil) { plain h[:label] } } }
            end
          end
          tbody(role: priorities && "rowgroup") do
            n.fetch(:rows, []).each(&render_row)
            if n[:rows].to_a.empty?
              tr(role: priorities && "row") { td(role: priorities && "cell", colspan: n[:headers].size) { div(class: "bpu-state") { glyph("folder"); plain n.fetch(:message) { ui_t("table.empty") } } } }
            end
          end
          tfoot(role: priorities && "rowgroup") { n[:summary].each(&render_row) } if n[:summary]
        end
      end
      p(class: "bpu-table-note") { plain n[:note] } if n[:note]
    end
  end

  register :data_table, kind: :group,
    required: {label: :text,
      columns: {list: {record: {key: :text, label: :text}, optional: {type: %w[text number date], align: DATA_ALIGN,
        sortable: :bool, filter: :bool, searchable: :bool, hidden: :bool, hidden_label: :bool, priority: TABLE_PRIORITY}}},
      rows: {min: 0, list: {row: {record: {value: :string}, optional: {content: DATA_CELL, search_text: :string}}}}},
    optional: BASE.merge(page_size: {integer: [1, 200]}, page_sizes: {list: {integer: [1, 200]}}, search: :bool, placeholder: :text,
      sort: :text, direction: %w[asc desc], column_menu: :bool, select_name: :text, row_key: :text,
      actions: ACTIONS, bulk_actions: ACTIONS, message: :text, presentation: TABLE_PRESENTATION),
    rules: [] do |n|
    columns = n[:columns]
    priorities = table_priorities(n, :columns)
    keys = columns.map { |c| c[:key] }
    BauplanUI.fail_at("data_table.columns", "keys must be unique") unless keys.uniq == keys
    BauplanUI.fail_at("data_table.columns", "at least one column must be visible") if columns.all? { |c| c[:hidden] }
    %i[sort row_key].each { |k| BauplanUI.unknown("data_table.#{k}", n[k], keys) if n[k] && !keys.include?(n[k]) }
    BauplanUI.fail_at("data_table.sort", "column #{n[:sort]} is not sortable") if n[:sort] && columns.find { |c| c[:key] == n[:sort] }[:sortable] == false
    BauplanUI.fail_at("data_table.row_key", "required with select_name") if n[:select_name] && !n[:row_key]
    BauplanUI.fail_at("data_table.select_name", "required with bulk_actions") if n[:bulk_actions] && !n[:select_name]
    n[:rows].each_with_index do |row, i|
      path = "data_table.rows[#{i}]"
      path += ".cells" if row.is_a?(Hash)
      cells = row_cells(row)
      BauplanUI.fail_at(path, "expected #{columns.size} cells") unless cells.size == columns.size
      cells.each_with_index do |cell, j|
        next if cell[:value].empty?
        good = case columns[j][:type]
        when "number" then cell[:value].match?(/\A-?\d+(\.\d+)?\z/)
        when "date" then cell[:value].match?(/\A\d{4}-\d{2}-\d{2}\z/) && Date.valid_date?(*cell[:value].split("-").map(&:to_i))
        else true
        end
        BauplanUI.fail_at("#{path}[#{j}].value", "expected a plain #{columns[j][:type]}, got #{cell[:value].inspect}") unless good
      end
    end
    size = n.fetch(:page_size, 10)
    sizes = [*n.fetch(:page_sizes, [5, 10, 25, 50]), size].uniq.sort
    align = ->(c) { c.fetch(:align, c[:type] == "number" ? "end" : "start") }
    base = n.fetch(:id) { next_id }
    pick = lambda do |label, **options|
      label(class: "bpu-choice") do
        input(type: "checkbox", autocomplete: "off", **options)
        span(class: "bpu-indicator") { glyph("check") }
        span(class: "bpu-sr") { plain label }
      end
    end
    div(**attrs(n), id: base, class: "bpu-table bpu-data", data_bpu_data: 1, data_bpu_presentation: n[:presentation],
        data_bpu_i18n: ui_messages("data_table", **DATA_TABLE_MESSAGES)) do
      div(class: "bpu-data-bar", data_bpu_live: true, hidden: true) do
        if n[:search] != false
          draw_field(label: ui_t("data_table.search", label: n[:label]), hidden_label: true, type: "search", icon: "search", autocomplete: "off",
            placeholder: n.fetch(:placeholder) { ui_t("data_table.placeholder") }, id: part_id(base, "search"), data: {"bpu-search" => ""})
        end
        columns.each_with_index do |c, i|
          next unless c[:filter]
          values = n[:rows].map { |r| row_cells(r)[i][:value] }.reject(&:empty?).uniq.sort
          draw_select(label: ui_t("data_table.filter", label: c[:label]), hidden_label: true, id: part_id(base, "filter-#{i}"), data: {"bpu-filter" => i.to_s},
            options: {"" => ui_t("data_table.any", label: c[:label])}.merge(values.to_h { |v| [v, v] }))
        end
        draw_button(label: ui_t("data_table.reset"), variant: "ghost", icon: "x", data: {"bpu-reset" => ""})
        div(class: "bpu-data-end") do
          if n[:column_menu]
            button(type: "button", class: "bpu-btn", data_variant: "outline", popovertarget: part_id(base, "columns")) do
              span(class: "bpu-btn-body") { glyph("sliders-horizontal"); plain ui_t("data_table.columns") }
            end
            div(id: part_id(base, "columns"), popover: "auto", class: "bpu-pop bpu-pop-menu", role: "group", aria_label: ui_t("data_table.visible_columns"), data_bpu_pop: "end") do
              columns.each_with_index do |c, i|
                label(class: "bpu-choice") do
                  input(type: "checkbox", checked: !c[:hidden], autocomplete: "off", data_bpu_column: i)
                  span(class: "bpu-indicator") { glyph("check") }
                  span { plain c[:label] }
                end
              end
            end
          end
          nodes(n[:actions]) if n[:actions]
        end
      end
      if n[:bulk_actions]
        div(class: "bpu-data-bulk", data_bpu_bulk: true, hidden: true, role: "group", aria_label: ui_t("data_table.selected_rows")) do
          span(data_bpu_selected: true) { plain ui_t("data_table.selected", count: 0) }
          nodes(n[:bulk_actions])
        end
      end
      div(class: "bpu-scroll", role: "region", tabindex: 0, aria_label: n[:label]) do
        table(role: priorities && "table") do
          caption(class: "bpu-sr") { plain n[:label] }
          thead(role: priorities && "rowgroup") do
            tr(role: priorities && "row") do
              th(scope: "col", role: priorities && "columnheader", class: "bpu-data-pick") { pick.call(ui_t("data_table.select_all"), data_bpu_all: true) } if n[:select_name]
              columns.each_with_index do |c, i|
                sorted = c[:key] == n[:sort] ? (n[:direction] == "desc" ? "descending" : "ascending") : nil
                th(scope: "col", role: priorities && "columnheader", data_align: align[c], data_bpu_col: i, data_bpu_type: c.fetch(:type, "text"), aria_sort: sorted, hidden: c[:hidden]) do
                  if c[:sortable] == false || c[:hidden_label]
                    span(class: c[:hidden_label] ? "bpu-sr" : nil) { plain c[:label] }
                  else
                    button(type: "button", class: "bpu-data-sort", data_bpu_sort: i) do
                      plain c[:label]
                      glyph("arrow-up-down"); glyph("arrow-up"); glyph("arrow-down")
                    end
                  end
                end
              end
            end
          end
          tbody(data_bpu_rows: true, role: priorities && "rowgroup") do
            first_column = columns.index { |c| !c[:hidden] } unless n[:select_name]
            n[:rows].each_with_index do |row, index|
              table_row(row, data_bpu_index: index, role: priorities && "row") do |cells, action|
                if n[:select_name]
                  value = cells[keys.index(n[:row_key])][:value]
                  td(class: "bpu-data-pick", role: priorities && "cell") do
                    surface_action(action, action[:label]) if action
                    pick.call(ui_t("data_table.select_row", value: value), name: n[:select_name], value: value, data_bpu_pick: true)
                  end
                end
                cells.each_with_index do |cell, i|
                  c = columns[i]
                  td(data_align: align[c], data_bpu_col: i, data_bpu_value: cell[:value], hidden: c[:hidden],
                    data_bpu_search_text: c[:searchable] == false ? "" : cell[:search_text],
                    role: priorities && "cell", data_bpu_priority: priorities&.[](i)) do
                    surface_action(action, action[:label]) if action && i == first_column
                    table_label(c) if priorities
                    if cell[:content]
                      draw(cell[:content])
                    elsif cell[:value].empty?
                      span(class: "bpu-data-blank") { span(aria_hidden: "true") { plain "—" }; span(class: "bpu-sr") { plain ui_t("data_table.no_value") } }
                    elsif c[:type] == "number"
                      plain data_number(cell[:value])
                    elsif c[:type] == "date"
                      date = Date.iso8601(cell[:value])
                      time(datetime: cell[:value]) { plain ui_t("data_table.date", month: abbr_month_names[date.month], day: date.day, year: date.year) }
                    else
                      plain cell[:value]
                    end
                  end
                end
              end
            end
          end
        end
        div(class: "bpu-state", hidden: !n[:rows].empty?, data_bpu_none: true) { glyph("search"); plain n.fetch(:message) { n[:rows].empty? ? ui_t("data_table.empty") : ui_t("data_table.no_matches") } }
      end
      div(class: "bpu-data-foot", data_bpu_live: true, hidden: true) do
        span(role: "status", data_bpu_status: true)
        div(class: "bpu-data-end") do
          draw_select(label: ui_t("data_table.page_size"), hidden_label: true, id: part_id(base, "size"), value: size.to_s, data: {"bpu-size" => ""},
            options: sizes.to_h { |s| [s.to_s, ui_t("data_table.per_page", count: s)] })
          span(data_bpu_pages: true, class: "bpu-data-pages")
          div(class: "bpu-data-steps") do
            draw_button(label: ui_t("data_table.previous_page"), icon: "chevron-left", icon_only: true, size: "sm", data: {"bpu-page" => "-1"})
            draw_button(label: ui_t("data_table.next_page"), icon: "chevron-right", icon_only: true, size: "sm", data: {"bpu-page" => "1"})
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
      BauplanUI.fail_at("chart.series[#{i}].values", "expected #{size} numbers, got #{s[:values].size}") unless s[:values].size == size
      BauplanUI.fail_at("chart.series[#{i}].values", "#{type} charts cannot show negative values") if %w[stacked horizontal donut].include?(type) && s[:values].any?(&:negative?)
    end
    BauplanUI.fail_at("chart.series", "use at most 5 series; group the rest or split the chart") if n[:series].size > 5
    if %w[horizontal donut].include?(type)
      BauplanUI.fail_at("chart.series", "#{type} takes exactly one series") unless n[:series].one?
      BauplanUI.fail_at("chart.labels", "a donut takes at most 5 parts; group the rest or use horizontal") if type == "donut" && size > 5
      BauplanUI.fail_at("chart.series[0].values", "a donut needs a total above zero") if type == "donut" && !n[:series].first[:values].sum.positive?
    end
    figure(**attrs(n), class: "bpu-viz") do
      figcaption(class: "bpu-viz-head") do
        div(class: n[:hidden_label] ? "bpu-sr" : nil) do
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
    optional: BASE.merge(DATE_RULES).merge(events: {min: 0, list: {record: {date: :date, label: :text}, optional: {detail: :text, tone: TONES}}}) do |n|
    date_rules!(n)
    div(**attrs(n.except(:name, :disabled)), role: "group", aria_label: n[:label], class: "bpu-calendar", data_bpu_dates: true) do
      input(type: "hidden", name: n[:name], value: n[:value], disabled: n[:disabled], data_bpu_date: "start", data_bpu_initial: n[:value].to_s, autocomplete: "off")
      input(type: "hidden", name: n[:name_end], value: n[:value_end], disabled: n[:disabled], data_bpu_date: "end", data_bpu_initial: n[:value_end].to_s, autocomplete: "off") if n[:mode] == "range"
      calendar_view(n)
    end
  end

  register :date_picker, kind: :control, required: {label: :text},
    optional: BASE.merge(DATE_RULES).merge(hint: :inline, error: :text, required: :bool, hidden_label: :bool) do |n|
    date_rules!(n)
    key = n.fetch(:id) { next_id }
    range = n[:mode] == "range"
    help = n[:error] || n[:hint]
    shared = {type: "date", min: n[:min], max: n[:max], required: n[:required], disabled: n[:disabled],
              aria_invalid: n[:error] ? "true" : nil, aria_describedby: help ? part_id(key, "help") : nil}
    div(**attrs(n.slice(:data, :aria)), class: "bpu-field bpu-picker", role: range || n[:aria] ? "group" : nil,
      aria_labelledby: range ? part_id(key, "label") : nil, data_bpu_dates: true) do
      label(for: key, id: part_id(key, "label"), class: n[:hidden_label] ? "bpu-sr" : nil) { plain n[:label] }
      div(class: "bpu-input", data_bpu_range: range) do
        input(**shared, id: key, name: n[:name], value: n[:value], data_bpu_date: "start", aria_label: range ? ui_t("date_picker.start", label: n[:label]) : nil)
        if range
          glyph("arrow-right")
          input(**shared, id: part_id(key, "end"), name: n[:name_end], value: n[:value_end], data_bpu_date: "end", aria_label: ui_t("date_picker.end", label: n[:label]))
        end
        button(type: "button", class: "bpu-picker-open", popovertarget: part_id(key, "calendar"), disabled: n[:disabled],
          aria_label: ui_t("date_picker.choose_from_calendar", label: n[:label]), title: ui_t("date_picker.open_calendar")) { glyph("calendar") }
      end
      span(id: part_id(key, "help"), data_error: !!n[:error]) { inline_text(help) } if help
      div(id: part_id(key, "calendar"), popover: "auto", class: "bpu-pop", role: "dialog", aria_label: ui_t("date_picker.choose", label: n[:label]), data_bpu_pop: "start") { calendar_view(n) }
    end
  end
end
