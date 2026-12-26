# frozen_string_literal: true

require "minitest/autorun"
require_relative "ui"
require_relative "space"

class WarehouseSpaceTest < Minitest::Test
  include WarehouseSpace

  Location = Struct.new(:name, :capacity, :stored, :held)

  def location(name, capacity, stored = 0, held = 0) = Location.new(name, capacity, stored, held)

  # Rendering validates every node against the loaded registry.
  def render(*locations)
    space_summary(locations).map { |node| BauplanUI.render(node) }.join
      .gsub(/<svg.*?<\/svg>/m, "").gsub(/<[^>]+>/, " ").split.join(" ")
  end

  def test_totals_stored_held_and_remaining_across_locations
    text = render(location("North", 40, 10, 5), location("South", 60, 30, 5))
    assert_includes text, "2 locations"
    assert_includes text, "50 of 100 pallet spaces"
    assert_includes text, "Stored 40 40%"
    assert_includes text, "Held for inbound 10 10%"
    assert_includes text, "Remaining 50 50%"
    refute_includes text, "overbooked"
  end

  def test_no_selection_is_not_reported_as_zero_capacity
    text = render
    assert_includes text, "No locations selected"
    refute_includes text, "0 total"
  end

  def test_location_with_nothing_in_it_is_fully_remaining
    text = render(location("North", 20))
    assert_includes text, "0 of 20 pallet spaces"
    assert_includes text, "Remaining 20 100%"
  end

  def test_no_configured_spaces
    assert_includes render(location("Yard", 0)), "No pallet spaces configured"
  end

  def test_use_without_any_capacity_is_overbooking
    text = render(location("Yard", 0, 2, 1))
    assert_includes text, "Overbooked by 3 pallet spaces"
    assert_includes text, "0 total, 2 stored, 1 held for inbound, 0 remaining"
  end

  def test_single_overbooked_location_is_stated_once
    nodes = space_summary([location("North", 10, 8, 5)])
    assert_equal [:capacity_meter], nodes.map { _1[:ui] }
    text = render(location("North", 10, 8, 5))
    assert_includes text, "Over capacity by 3 pallet spaces"
    assert_includes text, "Remaining 0 0%"
  end

  def test_free_space_elsewhere_does_not_hide_an_overbooked_location
    text = render(location("North", 10, 12, 3), location("South", 30, 5))
    assert_includes text, "North is overbooked"
    assert_includes text, "North: over by 5 pallet spaces. Open at other locations: 25 pallet spaces."
    assert_includes text, "Net remaining 20"
    refute_includes text, "Over capacity"
  end

  def test_overbooked_in_total_and_in_several_locations
    text = render(location("North", 10, 9, 2), location("South", 10, 10, 4), location("East", 10, 9))
    assert_includes text, "2 locations are overbooked"
    assert_includes text, "Open at other locations: 1 pallet space."
    assert_includes text, "Over capacity by 4 pallet spaces"
    assert_includes text, "Net remaining 0"
  end
end
