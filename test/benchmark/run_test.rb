# frozen_string_literal: true

require "minitest/autorun"
require "open3"
require "rbconfig"
require_relative "run"

class RailsUIBenchmarkTest < Minitest::Test
  Suite = RailsUIBenchmark

  def test_twelve_distinct_fictional_assignments_with_withheld_edits_and_reviews
    tasks = Suite::TASKS
    assert_equal({"adapted" => 4, "crud" => 4, "fresh" => 4}, tasks.map { |t| t["group"] }.tally)
    assert_equal 12, tasks.map { |t| t["id"] }.uniq.size
    assert_equal 12, Suite.run(["list"]).lines.size
    tasks.each do |task|
      id = task.fetch("id")
      brief = Suite.run(["brief", id])
      edit = Suite.run(["edit", id])
      review = JSON.parse(Suite.run(["review", id]))
      refute_empty task.fetch("data")
      assert_includes brief, JSON.pretty_generate(task["data"])
      assert_includes brief, task.fetch("brief")
      refute_includes brief, task.fetch("edit")
      assert_includes edit, task["edit"]
      refute_match(/bauplan|rubyui|tailwind|phlex/i, brief + edit)
      %w[human functional visual human_edit functional_edit].each do |field|
        refute_empty review.fetch(field).strip
        refute_includes brief + edit, review[field]
      end
    end
  end

  def test_seed_replays_complete_pairs_and_balances_order_within_groups
    assert_equal Suite.run(["card"]), Suite.run(%w[card 246])
    refute_equal Suite.schedule(246), Suite.schedule(247)
    [0, 5, 246].each do |seed|
      pairs = Suite.schedule(seed).each_slice(2).to_a
      assert_equal Suite::TASKS.map { |task| task["id"] }.sort, pairs.map { |pair| pair.first.first }.sort
      pairs.each do |first, second|
        assert_equal first.first, second.first
        assert_equal Suite::STACKS.sort, [first.last, second.last].sort
      end
      pairs.group_by { |pair| Suite.task(pair.first.first)["group"] }.each_value do |group|
        assert_equal({"bauplan_ui" => 2, "rubyui_tailwind" => 2}, group.map { |pair| pair.first.last }.tally)
      end
    end
  end

  # Artificial inputs exist only in memory to exercise the arithmetic.
  def completed_card(result = Suite.card(11))
    result["context"].transform_values! { "test only" }
    result["trials"].each do |trial|
      Suite::PHASES.each do |phase|
        row = trial.fetch(phase)
        Suite::FLAGS.each { |key| row[key] = key != "timed_out" }
        Suite::COSTS.each { |key| row[key] = 0 }
        row["seconds"] = 10
        row["input_tokens"] = 100
      end
    end
    result
  end

  def test_gates_human_outcome_and_costs_are_separate_for_each_phase_and_stack
    result = completed_card
    a, b, c, d = result["trials"].select { |t| t["stack"] == "bauplan_ui" }
    a["build"].merge!("repairs" => 2, "css_lines" => 6, "js_lines" => 3)
    b["build"].merge!("visual" => false, "human_success" => false, "css_lines" => 3)
    c["build"].merge!("timed_out" => true, "seconds" => 90)
    d["build"]["keyboard"] = false
    a["edit"].merge!("functional" => false, "input_tokens" => "unavailable")
    summary = Suite.score(result).fetch("summary")
    build = summary["build"]["bauplan_ui"]
    assert_equal [12, 8, 9, 11, 1], build.values_at("n", "first_pass", "accepted", "human_success", "timed_out")
    assert_equal [2, 1], build.values_at("with_css", "with_js")
    assert_equal [9, 3, 200, 1200, 2], build["totals"].values_at("css_lines", "js_lines", "seconds", "input_tokens", "repairs")
    assert_equal 11, summary["edit"]["bauplan_ui"]["first_pass"]
    assert_nil summary["edit"]["bauplan_ui"]["totals"]["input_tokens"]
    assert_equal 12, summary["build"]["rubyui_tailwind"]["first_pass"]
    assert_equal 1200, summary["edit"]["rubyui_tailwind"]["totals"]["input_tokens"]
  end

  def test_missing_pairs_replaced_trials_and_stale_or_unmeasured_cards_cannot_score
    assert_raises(ArgumentError) { Suite.score(Suite.card(11)) }
    [
      ->(c) { c["trials"].pop },
      ->(c) { c["trials"][1] = c["trials"].first },
      ->(c) { c["suite"] = "older" },
      ->(c) { c["context"]["fixture"] = " " },
      ->(c) { c["trials"].first.delete("edit") },
      ->(c) { c["trials"].first["build"]["human_success"] = "false" },
      ->(c) { c["trials"].first["edit"]["seconds"] = -1 },
      ->(c) { c["trials"].first["build"]["repairs"] = 0.1 },
      ->(c) { c["trials"].first["edit"]["input_tokens"] = nil },
      ->(c) { c["trials"].first["edit"]["css_lines"] = "unavailable" }
    ].each do |change|
      result = completed_card
      change.call(result)
      assert_raises(ArgumentError) { Suite.score(result) }
    end
  end

  def test_cli_scores_json_and_fails_cleanly_on_bad_input
    command = [RbConfig.ruby, File.join(__dir__, "run.rb")]
    # Generate and score with the same CLI on disk. A long-running test process
    # may have loaded a previous revision of the prompts before this test runs.
    template, errors, status = Open3.capture3(*command, "card", "11")
    assert status.success?, errors
    card = completed_card(JSON.parse(template))
    output, errors, status = Open3.capture3(*command, "score", "-", stdin_data: JSON.generate(card))
    assert status.success?, errors
    report = JSON.parse(output)
    assert_equal card.slice("suite", "seed", "context"), report.slice("suite", "seed", "context")
    assert_equal 12, report.dig("summary", "edit", "rubyui_tailwind", "n")
    [%w[score -], %w[brief unknown], %w[card bad], %w[edit]].each do |args|
      output, errors, status = Open3.capture3(*command, *args, stdin_data: "{")
      assert_empty output
      refute_empty errors
      assert_equal 2, status.exitstatus
    end
  end
end
