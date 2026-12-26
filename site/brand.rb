# frozen_string_literal: true

# Both the docs and the self-contained workshop use this mark.
module Brand
  MARK = '<rect class="mark-bar" x="4" y="3" width="15" height="58"/><path class="mark-red" d="M23 3H43a13 13 0 0 1 0 26H23Z"/><path class="mark-blue" d="M23 33H46a14 14 0 0 1 0 28H23Z"/>'
  LOGO = %(<svg class="mark" viewBox="0 0 64 64" aria-hidden="true">#{MARK}</svg>)
  FAVICON = %(<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><style>.mark-bar{fill:#17181a}.mark-red{fill:#f6401c}.mark-blue{fill:#2144ce}@media(prefers-color-scheme:dark){.mark-bar{fill:#f4f4f1}.mark-blue{fill:#6c89f5}}</style>#{MARK}</svg>)
end
