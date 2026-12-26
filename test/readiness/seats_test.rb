# frozen_string_literal: true

require "minitest/autorun"
require "json"
require "open3"
require "nokogiri"
require_relative "ui"
require_relative "seats"

class StudioSeatsTest < Minitest::Test
  include StudioSeats

  Person = Struct.new(:invited?)

  def test_invitations_occupy_seats
    summary = render_summary(5, false, true, false)
    figure = summary.at_css("figure")
    assert_equal "Studio seats", figure.at_css("figcaption [id]").text
    assert_equal figure.at_css("figcaption [id]")["id"], figure["aria-labelledby"]
    assert_includes summary.text, "3 of 5"
    assert_counts summary, 2, 1, 2
  end

  def test_exact_capacity_is_not_overbooked
    summary = render_summary(1, true)
    refute_includes summary.text, "Over capacity"
    assert_counts summary, 0, 1, 0
  end

  def test_overbooking_keeps_both_counts_and_no_available_seats
    summary = render_summary(2, true, true, false)
    assert_includes summary.text, "Over capacity by 1"
    assert_counts summary, 1, 2, 0
  end

  def test_no_people
    assert_counts render_summary(4), 0, 0, 4
  end

  def test_zero_capacity
    assert_counts render_summary(0), 0, 0, 0
    summary = render_summary(0, true)
    assert_includes summary.text, "Over capacity by 1"
    assert_counts summary, 0, 1, 0
  end

  private

  def render_summary(total, *invitations)
    nodes = seat_summary(total, invitations.map { |invited| Person.new(invited) })
    html, error, status = Open3.capture3(
      "bin/bauplan-ui", "-r", "test/readiness/ui.rb", "render",
      stdin_data: JSON.generate(ui: "stack", children: nodes)
    )
    assert status.success?, error
    Nokogiri::HTML5.fragment(html)
  end

  def assert_counts(summary, active, invited, available)
    assert_includes summary.text, "Studio seats"
    assert_equal %w[Active Invited Available], summary.css("dt").map(&:text)
    counts = summary.css("dd").map { |dd| Integer((dd.at_css("b") || dd).text) }
    assert_equal [active, invited, available], counts
  end
end
