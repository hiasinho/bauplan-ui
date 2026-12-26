# frozen_string_literal: true

# Pallet-space summary for the selected locations. Returns BauplanUI nodes and
# needs the capacity_meter registration from test/readiness/ui.rb (and ui.css).
# Each location responds to name, capacity, stored and held (whole pallet spaces).
module WarehouseSpace
  def space_summary(locations)
    locations = locations.to_a
    if locations.empty?
      return [{ui: :empty, id: "space-summary", title: "No locations selected",
               description: "Select a location to see its pallet spaces."}]
    end

    total = locations.sum(&:capacity)
    stored = locations.sum(&:stored)
    held = locations.sum(&:held)
    scope = locations.one? ? locations.first.name : "#{locations.size} locations"
    over = locations.filter_map do |location|
      spaces = location.stored + location.held - location.capacity
      [location, spaces] if spaces.positive?
    end

    # A meter needs a total above zero.
    if total.zero?
      if over.empty?
        return [{ui: :empty, id: "space-summary", title: "No pallet spaces configured",
                 description: "#{scope}: 0 total, 0 stored, 0 held for inbound, 0 remaining."}]
      end
      return [{ui: :alert, id: "space-summary", tone: :danger,
               title: "Overbooked by #{space_count(stored + held)}",
               description: "#{scope}: 0 total, #{space_number(stored)} stored, " \
                            "#{space_number(held)} held for inbound, 0 remaining."}]
    end

    net_of_overbooking = locations.size > 1 && over.any?
    meter = {ui: :capacity_meter, id: "space-summary", label: "Pallet spaces", description: scope,
             unit: "pallet spaces", total: total, overflow: "show",
             remainder_label: net_of_overbooking ? "Net remaining" : "Remaining",
             segments: [{label: "Stored", value: stored}, {label: "Held for inbound", value: held}]}
    return [meter] unless net_of_overbooking

    # Totals net one location's free space against another's overbooking, so say where it is.
    open = locations.sum { |location| [location.capacity - location.stored - location.held, 0].max }
    title = over.one? ? "#{over.first.first.name} is overbooked" : "#{over.size} locations are overbooked"
    detail = over.map { |location, spaces| "#{location.name}: over by #{space_count(spaces)}" }.join("; ")
    detail += ". Open at other locations: #{space_count(open)}." if open.positive?
    [{ui: :alert, id: "space-summary-overbooked", tone: :warning, title: title, description: detail}, meter]
  end

  private

  def space_number(value) = value.to_s.reverse.scan(/\d{1,3}/).join(",").reverse

  def space_count(value) = "#{space_number(value)} pallet #{value == 1 ? 'space' : 'spaces'}"
end
