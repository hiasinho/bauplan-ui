# frozen_string_literal: true

require "digest"
require "json"

module RailsUIBenchmark
  TASKS = JSON.parse(File.read(File.join(__dir__, "tasks.json"), encoding: "UTF-8"))
  STACKS = %w[bauplan_ui rubyui_tailwind].freeze
  PHASES = %w[build edit].freeze
  CONTEXT = %w[model fixture bauplan_ui rubyui_tailwind tools budget evidence].freeze
  GATES = %w[functional visual keyboard].freeze
  FLAGS = GATES + %w[human_success timed_out]
  TOKENS = %w[input_tokens output_tokens].freeze
  COSTS = TOKENS + %w[seconds repairs source_bytes css_lines js_lines]
  PROMPT = <<~TEXT
    Build the screen at / in the supplied local Rails app. Use the installed UI stack's
    components and add any Rails behaviour needed. Start with the fictional data below.
    Persist saved records across reloads. Use safe Rails submissions, server validation
    and accessible errors with attempted values intact. Keep interactions working after
    Turbo navigation. Add a focused test.

    Make the main action easy to find. Support keyboard use, visible focus, meaningful
    labels and both colour schemes. Keep long text and controls usable on a 320 px
    phone, a wide desktop and in a 420 px content area on desktop. Check the result
    in the browser. Work locally without external services or additional UI libraries.
  TEXT
  EDIT_PROMPT = "Keep all previous requirements and tests working."
  SUITE = Digest::SHA256.hexdigest(JSON.generate([PROMPT, EDIT_PROMPT, TASKS]))

  module_function

  def task(id)
    TASKS.find { |t| t["id"] == id } or raise ArgumentError, "Unknown task #{id.inspect}"
  end

  # Start each stack first twice per group. Shuffle pairs without separating them.
  def schedule(seed)
    raise ArgumentError, "Expected an integer seed" unless seed.is_a?(Integer)

    rng = Random.new(seed)
    pairs = TASKS.group_by { |t| t["group"] }.values.flat_map do |group|
      group.shuffle(random: rng).each_with_index.map do |t, i|
        order = i.even? ? STACKS : STACKS.reverse
        order.map { |stack| [t["id"], stack] }
      end
    end
    pairs.shuffle(random: rng).flatten(1)
  end

  def card(seed)
    trials = schedule(seed).map do |id, stack|
      phases = PHASES.to_h { |phase| [phase, (FLAGS + COSTS).to_h { |field| [field, nil] }] }
      {"task" => id, "stack" => stack}.merge(phases)
    end
    {"suite" => SUITE, "seed" => seed, "context" => CONTEXT.to_h { |key| [key, ""] }, "trials" => trials}
  end

  def validate_phase!(values, path)
    raise ArgumentError, "Expected measurements for #{path}" unless values.is_a?(Hash)
    FLAGS.each do |key|
      raise ArgumentError, "Expected true or false at #{path}.#{key}" unless [true, false].include?(values[key])
    end
    COSTS.each do |key|
      value = values[key]
      next if TOKENS.include?(key) && value == "unavailable"
      next if value.is_a?(Integer) && value >= 0

      raise ArgumentError, "Expected a nonnegative integer at #{path}.#{key}"
    end
  end

  def validate!(result)
    raise ArgumentError, "Wrong benchmark suite" unless result.is_a?(Hash) && result["suite"] == SUITE
    context = result["context"]
    CONTEXT.each do |key|
      next if context.is_a?(Hash) && context[key].is_a?(String) && !context[key].strip.empty?

      raise ArgumentError, "Missing context.#{key}"
    end
    trials = result["trials"]
    plan = schedule(result["seed"])
    unless trials.is_a?(Array) && trials.size == plan.size
      raise ArgumentError, "Expected all #{plan.size} trials"
    end
    plan.each_with_index do |(id, stack), index|
      trial = trials[index]
      unless trial.is_a?(Hash) && trial.values_at("task", "stack") == [id, stack]
        raise ArgumentError, "Expected #{id}/#{stack} at trials[#{index}]"
      end
      PHASES.each { |phase| validate_phase!(trial[phase], "#{id}.#{stack}.#{phase}") }
    end
  end

  def summarize(rows)
    accepted = rows.select { |row| !row["timed_out"] && GATES.all? { |key| row[key] } }
    counts = FLAGS.to_h { |key| [key, rows.count { |row| row[key] }] }
    totals = COSTS.to_h do |key|
      values = rows.map { |row| row.fetch(key) }
      [key, values.include?("unavailable") ? nil : values.sum]
    end
    counts.merge(
      "n" => rows.size, "accepted" => accepted.size,
      "first_pass" => accepted.count { |row| row["repairs"].zero? },
      "with_css" => rows.count { |row| row["css_lines"].positive? },
      "with_js" => rows.count { |row| row["js_lines"].positive? },
      "totals" => totals
    )
  end

  def score(result)
    validate!(result)
    by_stack = result["trials"].group_by { |trial| trial["stack"] }
    phases = PHASES.to_h do |phase|
      [phase, by_stack.transform_values { |trials| summarize(trials.map { |trial| trial.fetch(phase) }) }]
    end
    result.slice("suite", "seed", "context").merge("summary" => phases)
  end

  def run(args)
    case args
    in ["list"] then TASKS.map { |t| "#{t['group']}\t#{t['id']}" }.join("\n")
    in ["brief", id]
      t = task(id)
      [PROMPT.strip, t.fetch("brief"), JSON.pretty_generate(t.fetch("data"))].join("\n\n")
    in ["edit", id] then "#{EDIT_PROMPT} #{task(id).fetch('edit')}"
    in ["review", id] then JSON.pretty_generate(task(id).fetch("review"))
    in ["card"] then JSON.pretty_generate(card(246))
    in ["card", seed] then JSON.pretty_generate(card(Integer(seed, 10)))
    in ["score", path]
      input = path == "-" ? $stdin.read : File.read(path, encoding: "UTF-8")
      JSON.pretty_generate(score(JSON.parse(input)))
    else raise ArgumentError, "Usage: ruby test/benchmark/run.rb list | brief ID | edit ID | review ID | card [SEED] | score FILE"
    end
  end
end

if $PROGRAM_NAME == __FILE__
  begin
    puts RailsUIBenchmark.run(ARGV)
  rescue ArgumentError, JSON::ParserError, SystemCallError => e
    warn e.message
    exit 2
  end
end
