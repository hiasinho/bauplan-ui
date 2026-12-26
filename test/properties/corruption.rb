# frozen_string_literal: true

module BauplanUIProperties
  def self.failure_of(tree)
    yield tree
    nil
  rescue BauplanUI::Invalid => e
    e
  rescue StandardError => e
    raise Failure, "expected BauplanUI::Invalid, got #{e.class}: #{e.message} (#{e.backtrace&.first})"
  end

  property :corruption_paths, "one broken prop in a valid tree is rejected at exactly that prop, the same way every time",
    generate: lambda { |draw|
      tree = TreeGen.new(draw, budget: 8).node
      mutation, path = Corrupt.call(tree, draw)
      {"tree" => tree, "mutation" => mutation, "path" => path}
    },
    check: lambda { |input|
      tree, expected = input.fetch("tree"), input.fetch("path")
      error = failure_of(Schema.copy(tree)) { |copy| BauplanUI.validate(copy) }
      ensure!(error) { "accepted a tree with #{input["mutation"]} at #{expected}" }
      ensure!(error.path == expected) { "#{input["mutation"]}: reported #{error.path} (#{error.detail}), expected #{expected}" }
      ensure!(!error.detail.to_s.strip.empty? && error.message == "#{error.path}: #{error.detail}", "error message is not \"path: detail\"")

      signature = [error.path, error.detail]
      again = failure_of(Schema.copy(tree)) { |copy| BauplanUI.validate(copy) }
      ensure!(again && [again.path, again.detail] == signature, "the same tree fails differently the second time")
      rendered = failure_of(Schema.copy(tree)) { |copy| BauplanUI.render(copy) }
      ensure!(rendered && [rendered.path, rendered.detail] == signature) { "render reports #{rendered&.message.inspect}, validate #{error.message.inspect}" }
      symbols = failure_of(Schema.symbolize(Schema.copy(tree))) { |copy| BauplanUI.validate(copy) }
      ensure!(symbols && [symbols.path, symbols.detail] == signature) { "symbol keys report #{symbols&.message.inspect}, string keys #{error.message.inspect}" }

      if BauplanUI.respond_to?(:diagnose)
        issues = failure_of(Schema.copy(tree)) { |copy| break BauplanUI.diagnose(copy) }
        paths = Array(issues).map { |issue| issue[:path] || issue["path"] }
        ensure!(paths.include?(expected)) { "diagnose reports #{paths.inspect}, not #{expected} for #{input["mutation"]}" }
        ensure!(paths.length == 1) { "one corruption at #{expected} produced #{paths.length} diagnostics: #{paths.inspect}" }
      end
    }
end
