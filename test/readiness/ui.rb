# frozen_string_literal: true
# An application-local leaf written against the public registration API only.
# Load once, then serve ui.css after bauplan-ui.css:
#   bin/bauplan-ui -r test/readiness/ui.rb contract capacity_meter --compact
require_relative "../../lib/bauplan_ui"

module CapacityMeter
  TONES = %w[accent neutral positive warning neutral].freeze
  # One texture per position, so segments never rely on color alone.
  # A 6px tile repeats twice inside a legend swatch, so both stay recognizable.
  MARKS = [nil, "M-1.5 1.5l3-3M0 6l6-6M4.5 7.5l3-3", :dot, "M3 0v6", "M0 3h6M3 0v6"].freeze
  MAX = 1_000_000_000_000
  EXAMPLE = {
    ui: "capacity_meter", label: "Studio desks", description: "West studio, Tuesday", unit: "desks", total: 48,
    segments: [{label: "Occupied", value: 29}, {label: "Reserved", value: 8}], limit: 42, limit_label: "Comfort limit"
  }.freeze

  class << self
    # Exact decimals: 0.1 + 0.2 fills a capacity of 0.3 without exceeding it.
    def exact(value) = Rational(value.to_s)

    def number(value)
      whole, fraction = exact(value).round(2).divmod(1)
      digits = whole.to_s.reverse.scan(/\d{1,3}/).join(",").reverse
      cents = (fraction * 100).to_i
      cents.zero? ? digits : "#{digits}.#{cents.to_s.rjust(2, '0').delete_suffix('0')}"
    end

    # Rounding must not turn "a little" into nothing or "nearly full" into full.
    def percent(share)
      points = share * 100
      return "<1%" if points.positive? && points < Rational(1, 2)
      return ">99%" if points >= Rational(199, 2) && points < 100
      "#{points.round}%"
    end

    # Allocate the rounded headline among the occupied segments by largest
    # remainder. Break ties in legend order; the balance is always free.
    def shares(values, total)
      points = values.map { |value| value * 100 / total }
      used = points.sum.round
      labels = points.map(&:floor)
      ranking = points.each_index.sort_by { |i| [labels[i] - points[i], i] }
      ranking.first(used - labels.sum).each { |i| labels[i] += 1 }
      labels << [100 - used, 0].max
      points << [100 - points.sum, 0].max
      labels.each_with_index.map do |number, i|
        next "<1%" if number.zero? && points[i].positive?
        next ">99%" if number == 100 && points[i] < 100
        "#{number}%"
      end
    end

    def at(share) = "#{(share * 100).to_f.round(3)}%"
  end
end

BauplanUI.register :capacity_meter, kind: :content,
  description: "Segmented capacity meter showing what is taken, what is left and an optional limit. For seats, storage or any bounded stock.",
  example: CapacityMeter::EXAMPLE,
  required: {label: :text, total: {number: [0.01, CapacityMeter::MAX]},
    segments: {list: {record: {label: :text, value: {number: [0, CapacityMeter::MAX]}}, optional: {tone: BauplanUI::TONES}}}},
  optional: BauplanUI::BASE.merge(description: :text, unit: :text, remainder_label: :text,
    limit: {number: [0.01, CapacityMeter::MAX]}, limit_label: :text, overflow: %w[reject show],
    actions: {slot: %i[action control]}) do |n|
  meter = CapacityMeter
  segments, rest = n[:segments], n.fetch(:remainder_label, "Free")
  BauplanUI.fail_at("capacity_meter.segments", "use at most 5 segments; group the rest") if segments.size > 5
  names = segments.map { |segment| segment[:label] } + [rest]
  BauplanUI.fail_at("capacity_meter.segments", "segment labels must be unique and differ from the remainder label #{rest.inspect}") unless names.uniq == names

  total = meter.exact(n[:total])
  values = segments.map { |segment| meter.exact(segment[:value]) }
  used = values.sum
  over = used > total
  if over && n[:overflow] != "show"
    BauplanUI.fail_at("capacity_meter.segments", "values add up to #{meter.number(used)}, more than total #{meter.number(total)}. Correct them, or set overflow: \"show\" if overbooking is real")
  end
  limit = n[:limit] && meter.exact(n[:limit])
  BauplanUI.fail_at("capacity_meter.limit", "cannot exceed total #{meter.number(total)}") if limit && limit > total
  BauplanUI.fail_at("capacity_meter.limit_label", "requires limit") if n[:limit_label] && !limit

  scale = over ? used : total
  unit = n[:unit] ? " #{n[:unit]}" : ""
  tones = segments.each_with_index.map { |segment, i| segment.fetch(:tone, meter::TONES[i]) }
  key = n.fetch(:id) { next_id }
  title, clip = part_id(key, "title"), part_id(key, "clip")
  fills = segments.each_index.map { |i| part_id(key, "fill-#{i + 1}") }
  # Prefer breaks between thousands groups to splitting a digit run.
  number = lambda do |value|
    meter.number(value).split(/(?<=,)/).each_with_index do |group, i|
      wbr unless i.zero?
      plain group
    end
  end
  swatch = lambda do |fill|
    svg(class: "bpu-capacity-swatch", width: 12, height: 12, aria_hidden: "true", focusable: "false") do |s|
      inset = fill ? 0 : 0.5
      s.rect(x: inset, y: inset, width: 12 - 2 * inset, height: 12 - 2 * inset, rx: 2,
             fill: fill ? "url(##{fill})" : nil, class: fill ? nil : "bpu-capacity-empty")
    end
  end

  state = if over then "over" elsif limit && used > limit then "limit" else "within" end
  figure(**attrs(n), class: "bpu-capacity", aria_labelledby: title, data_bpu_state: state) do
    figcaption(class: "bpu-capacity-head") do
      div do
        strong(id: title) { plain n[:label] }
        small { plain n[:description] } if n[:description]
      end
      div(class: "bpu-capacity-actions") { nodes(n[:actions]) } if n[:actions]&.any?
    end
    p(class: "bpu-capacity-reading") do
      span(dir: "ltr") do
        b { number.call(used) }
        plain " "
        span(class: "bpu-capacity-of") do
          plain "of "
          number.call(total)
          plain unit
        end
      end
      span(class: "bpu-capacity-status", dir: "ltr") do
        if over
          plain "Over capacity by "
          number.call(used - total)
          plain unit
        else
          plain "#{meter.percent(used / total)} allocated"
        end
      end
    end

    # The drawing repeats the list below, so assistive technology skips it.
    svg(class: "bpu-capacity-rail", width: "100%", height: 44, aria_hidden: "true", focusable: "false") do |s|
      s.defs do
        s.clipPath(id: clip) { s.rect(x: 0, y: 6, width: "100%", height: 28, rx: 7) }
        fills.each_with_index do |id, i|
          s.pattern(id: id, width: 6, height: 6, patternUnits: "userSpaceOnUse", data_bpu_tone: tones[i]) do
            s.rect(class: "bpu-capacity-ink", width: 6, height: 6)
            case meter::MARKS[i]
            when :dot then s.circle(class: "bpu-capacity-dot", cx: 3, cy: 3, r: 1.5)
            when String then s.path(class: "bpu-capacity-mark", d: meter::MARKS[i])
            end
          end
        end
      end
      s.g(clip_path: "url(##{clip})") do
        s.rect(class: "bpu-capacity-empty", x: 0, y: 6, width: "100%", height: 28)
        offset = 0
        values.each_with_index do |value, i|
          next unless value.positive?
          s.rect(class: "bpu-capacity-segment", x: meter.at(offset / scale), y: 6, width: meter.at(value / scale), height: 28, fill: "url(##{fills[i]})")
          offset += value
          s.line(class: "bpu-capacity-gap", x1: meter.at(offset / scale), x2: meter.at(offset / scale), y1: 6, y2: 34) if offset < scale
        end
        # A share too small to see still gets a two-pixel stroke.
        offset = 0
        values.each_with_index do |value, i|
          middle = meter.at((offset + value / 2) / scale)
          s.line(class: "bpu-capacity-sliver", x1: middle, x2: middle, y1: 6, y2: 34, data_bpu_tone: tones[i]) if value.positive? && value / scale < Rational(1, 100)
          offset += value
        end
      end
      s.rect(class: "bpu-capacity-frame", x: 0, y: 6, width: "100%", height: 28, rx: 7)
      (0..10).each { |i| s.line(class: "bpu-capacity-tick", x1: "#{i * 10}%", x2: "#{i * 10}%", y1: 38, y2: i % 5 == 0 ? 44 : 41) }
      if over
        s.rect(class: "bpu-capacity-excess", x: meter.at(total / scale), y: 35, width: meter.at((used - total) / scale), height: 3)
        s.line(class: "bpu-capacity-full", x1: meter.at(total / scale), x2: meter.at(total / scale), y1: 1, y2: 39)
      end
      s.line(class: "bpu-capacity-threshold", x1: meter.at(limit / scale), x2: meter.at(limit / scale), y1: 0, y2: 38) if limit
    end
    div(class: "bpu-capacity-scale", aria_hidden: "true") do
      [0, scale / 2, scale].each { |mark| span { number.call(mark) } }
    end

    dl(class: "bpu-capacity-legend") do
      entries = names.zip(values + [[total - used, 0].max], fills + [nil])
      percentages = meter.shares(values, total)
      entries.each_with_index do |(name, value, fill), i|
        div do
          dt do
            swatch.call(fill)
            span { plain name }
          end
          dd do
            b(dir: "ltr") { number.call(value) }
            small(dir: "ltr") { plain percentages[i] }
          end
        end
      end
    end
    if limit
      p(class: "bpu-capacity-limit") do
        svg(width: 12, height: 14, aria_hidden: "true", focusable: "false") { |s| s.line(class: "bpu-capacity-threshold", x1: 6, x2: 6, y1: 0, y2: 14) }
        span do
          plain "#{n.fetch(:limit_label, 'Limit')}: "
          number.call(limit)
          plain unit
        end
        strong do
          bdi(dir: "ltr") do
            plain "Exceeded by " if used > limit
            number.call((used - limit).abs)
            plain unit
            plain " of headroom" unless used > limit
          end
        end
      end
    end
  end
end
